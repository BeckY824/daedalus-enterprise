/**
 * 结算金额·历史迁移的整条流程（1212A-67E）：脚本 scripts/ent-settle-history.ts 和用例都调这两个函数；规则和判断在 settle-history.ts。
 * 默认只数不写：不给 apply 就一行不写、不落名单。写入要同时给：apply、全部期望条数、名单文件路径；任一缺 / 对不上 = 停，什么都不写。
 * 时间由调用方给（脚本用当下，用例用固定时钟）。输出只有条数和 id，没有名称、没有号码、没有具体金额（金额只报合计差）。
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import {
  读范围, 汇总, 核期望, 造名单, 写入, 回读, 算撤回, 撤回,
  type 期望数, type 名单文件, type 操作人, type 留痕写法, type 数结果, type 撤回跳过原因,
} from "./settle-history";

export type 迁移选项 = {
  现在: Date;
  apply?: boolean;
  期望?: 期望数;
  名单路径?: string;
  批次?: string;
  依据?: string;
  操作?: 操作人;
  写法?: 留痕写法;
};
export type 迁移结果 =
  | { 状态: "只数"; 数: 数结果 }
  | { 状态: "停"; 原因: string[]; 数: 数结果 }
  | { 状态: "已写"; 数: 数结果; 写了: number; 回读不符: string[]; 名单路径: string };

const 默认写法 = (批次: string, 依据: string): 留痕写法 => ({
  加前缀: (s) => `[批次 ${批次} · 依据 ${依据}] ${s}`,
  加详情: (d, id) => ({ 批次, 依据, ...d, 对应行: { Project: id } }),
});

/** 落名单：权限 600、不覆盖已有文件（已有就停，免得盖掉上一次的改前名单） */
function 落名单(路径: string, 内容: 名单文件) {
  mkdirSync(path.dirname(路径), { recursive: true });
  writeFileSync(路径, JSON.stringify(内容), { mode: 0o600, flag: "wx" });
  chmodSync(路径, 0o600);
}

export async function 跑迁移(o: 迁移选项): Promise<迁移结果> {
  const { 行, 排掉老单 } = await 读范围(prisma);
  const 数 = 汇总(行, 排掉老单);
  if (!o.apply) return { 状态: "只数", 数 };
  const 停 = (原因: string[]): 迁移结果 => ({ 状态: "停", 原因, 数 });
  const 缺: string[] = [];
  if (!o.期望) 缺.push("写入要给全部期望条数（总数、已确认、币种不同、待确认）");
  if (!o.名单路径) 缺.push("写入要给改前名单的路径");
  if (!o.批次 || !o.依据 || !o.操作) 缺.push("写入要给批次、依据、操作人");
  if (缺.length) return 停(缺);
  const 不符 = 核期望(数, o.期望!);
  if (不符.length) return 停(["期望数对不上，什么都没写：", ...不符]);
  // 0 条：不落名单（免得盖掉或造一份空名单），直接回「已写 0」
  if (!行.length) return { 状态: "已写", 数, 写了: 0, 回读不符: [], 名单路径: "" };
  if (existsSync(o.名单路径!)) return 停(["名单文件已存在，不覆盖（换一个路径；若是上次没写成功留下的，确认库里没有历史迁移的行后删掉它）"]);
  const 名单 = 造名单(行, o.现在, o.批次!, o.依据!, o.期望!);
  落名单(o.名单路径!, 名单);
  const 写法 = o.写法 ?? 默认写法(o.批次!, o.依据!);
  const 写了 = await prisma.$transaction((tx) => 写入(tx, 名单, o.操作!, o.现在, 写法), { timeout: 300_000, maxWait: 60_000 });
  const 回读不符 = await 回读(prisma, 名单);
  return { 状态: "已写", 数, 写了, 回读不符, 名单路径: o.名单路径! };
}

export type 撤回选项 = { 现在: Date; 名单路径: string; apply?: boolean; 批次?: string; 依据?: string; 操作?: 操作人; 写法?: 留痕写法 };
export type 撤回结果 =
  | { 状态: "只数"; 可撤: number; 跳过: Record<string, number>; 跳过ids: { id: string; 原因: 撤回跳过原因 }[] }
  | { 状态: "停"; 原因: string[] }
  | { 状态: "已撤"; 撤了: number; 跳过: Record<string, number>; 跳过ids: { id: string; 原因: 撤回跳过原因 }[] };

export async function 跑撤回(o: 撤回选项): Promise<撤回结果> {
  let 名单: 名单文件;
  try { 名单 = JSON.parse(readFileSync(o.名单路径, "utf8")) as 名单文件; } catch { return { 状态: "停", 原因: ["名单文件读不了或不是迁移名单"] }; }
  if (名单.版本 !== 1 || !Array.isArray(名单.行)) return { 状态: "停", 原因: ["名单文件格式不对"] };
  const 计划 = await 算撤回(prisma, 名单);
  const 跳过: Record<string, number> = {};
  for (const s of 计划.跳过) 跳过[s.原因] = (跳过[s.原因] ?? 0) + 1;
  if (!o.apply) return { 状态: "只数", 可撤: 计划.撤.length, 跳过, 跳过ids: 计划.跳过 };
  if (!o.批次 || !o.依据 || !o.操作) return { 状态: "停", 原因: ["撤回要给批次、依据、操作人"] };
  const 撤了 = await prisma.$transaction((tx) => 撤回(tx, 计划, o.操作!, o.现在, o.写法 ?? 默认写法(o.批次!, o.依据!)), { timeout: 300_000, maxWait: 60_000 });
  return { 状态: "已撤", 撤了, 跳过, 跳过ids: 计划.跳过 };
}
