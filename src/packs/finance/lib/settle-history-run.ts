/**
 * 结算金额·历史迁移的整条流程（1212A-67E）：脚本 scripts/ent-settle-history.ts 和用例都调这两个函数；规则和判断在 settle-history.ts。
 * 默认只数不写：不给 apply 就一行不写、不落名单。写入要同时给：apply、全部期望条数、名单文件路径；任一缺 / 对不上 = 停，什么都不写。
 * 时间由调用方给（脚本用当下，用例用固定时钟）。输出只有条数和 id，没有名称、没有号码、没有具体金额（金额只报合计差）。
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from "node:fs";
import path from "node:path";
import { 包库带原始, 包库 } from "@/lib/pack-db";
import {
  读范围, 汇总, 核期望, 造名单, 写入, 回读, 算撤回, 撤回, 回读撤, 核操作人, 核对,
  type 期望数, type 名单文件, type 操作人, type 留痕写法, type 数结果, type 撤回跳过原因, type 核对结果,
} from "@/packs/finance/lib/settle-history";

const prisma = 包库带原始("财务");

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

/** 事务限时 15 秒（c2 上 97 行远用不到；久了说明锁住了别人，宁可整批回滚） */
const 事务选项 = { timeout: 15_000, maxWait: 15_000 };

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
  const { 行, 排掉老单, 异常状态订单 } = await 读范围(prisma);
  const 数 = 汇总(行, 排掉老单, 异常状态订单);
  const 停 = (原因: string[]): 迁移结果 => ({ 状态: "停", 原因, 数 });
  // 只数时给了操作人也核一遍（上线链空跑就把 OP 问题挑出来，不等到写）
  if (!o.apply) {
    if (o.操作) { const 话 = await 核操作人(包库("财务"), o.操作.id); if (话) return 停([话]); }
    return { 状态: "只数", 数 };
  }
  const 缺: string[] = [];
  if (!o.期望) 缺.push("写入要给全部期望条数（总数、已确认、币种不同、待确认）");
  if (!o.名单路径) 缺.push("写入要给改前名单的路径");
  if (!o.批次 || !o.依据 || !o.操作) 缺.push("写入要给批次、依据、操作人");
  if (缺.length) return 停(缺);
  const 人话 = await 核操作人(包库("财务"), o.操作!.id);
  if (人话) return 停([人话]);
  const 不符 = 核期望(数, o.期望!);
  if (不符.length) return 停(["期望数对不上，什么都没写：", ...不符]);
  // 0 条：不落名单（免得盖掉或造一份空名单），直接回「已写 0」
  if (!行.length) return { 状态: "已写", 数, 写了: 0, 回读不符: [], 名单路径: "" };
  if (existsSync(o.名单路径!)) return 停(["名单文件已存在，不覆盖（换一个路径；若是上次没写成功留下的，确认库里没有历史迁移的行后删掉它）"]);
  const 名单 = 造名单(行, o.现在, o.批次!, o.依据!, o.期望!);
  落名单(o.名单路径!, 名单);
  const 写法 = o.写法 ?? 默认写法(o.批次!, o.依据!);
  // 写、回读在同一个事务里：回读不符整批回滚（报错里带 id），不会出现「已提交、回读才发现不对」
  const 写了 = await prisma.$transaction(async (tx) => {
    const n = await 写入(tx, 名单, o.操作!, o.现在, 写法);
    const 不符 = await 回读(tx, 名单);
    if (不符.length) throw new Error(`写入后回读不一致 ${不符.length} 条，整批回滚（一行没留）：${不符.join(" ")}`);
    return n;
  }, 事务选项);
  return { 状态: "已写", 数, 写了, 回读不符: [], 名单路径: o.名单路径! };
}

export type 撤回选项 = { 现在: Date; 名单路径: string; /** 名单里的行数（= 可撤 + 各类跳过）；写时必给，对不上就停 */ 期望名单数?: number; apply?: boolean; 批次?: string; 依据?: string; 操作?: 操作人; 写法?: 留痕写法 };
export type 撤回结果 =
  | { 状态: "只数"; 名单数: number; 可撤: number; 跳过: Record<string, number>; 跳过ids: { id: string; 原因: 撤回跳过原因 }[] }
  | { 状态: "停"; 原因: string[] }
  | { 状态: "已撤"; 名单数: number; 撤了: number; 跳过: Record<string, number>; 跳过ids: { id: string; 原因: 撤回跳过原因 }[] };

export async function 跑撤回(o: 撤回选项): Promise<撤回结果> {
  let 名单: 名单文件;
  try { 名单 = JSON.parse(readFileSync(o.名单路径, "utf8")) as 名单文件; } catch { return { 状态: "停", 原因: ["名单文件读不了或不是迁移名单"] }; }
  if (名单.版本 !== 2 || !Array.isArray(名单.行)) return { 状态: "停", 原因: ["名单文件格式不对"] };
  const 名单数 = 名单.行.length;
  if (o.期望名单数 !== undefined && o.期望名单数 !== 名单数) return { 状态: "停", 原因: [`名单行数对不上：期望 ${o.期望名单数}，名单里 ${名单数}，什么都没写`] };
  const 汇跳 = (跳过: { 原因: string }[]) => { const m: Record<string, number> = {}; for (const s of 跳过) m[s.原因] = (m[s.原因] ?? 0) + 1; return m; };
  if (!o.apply) {
    const 计划 = await 算撤回(prisma, 名单);
    return { 状态: "只数", 名单数, 可撤: 计划.撤.length, 跳过: 汇跳(计划.跳过), 跳过ids: 计划.跳过 };
  }
  if (o.期望名单数 === undefined) return { 状态: "停", 原因: ["撤回写入要给 --expect <名单行数>（名单 N = 可撤 + 各类跳过）"] };
  if (!o.批次 || !o.依据 || !o.操作) return { 状态: "停", 原因: ["撤回要给批次、依据、操作人"] };
  const 人话 = await 核操作人(包库("财务"), o.操作.id);
  if (人话) return { 状态: "停", 原因: [人话] };
  // 算撤回、撤、回读都在同一个事务里：算完到写之间没人能插进来；回读不符整批回滚
  const 做 = await prisma.$transaction(async (tx) => {
    const 计划 = await 算撤回(tx, 名单);
    const 撤了 = await 撤回(tx, 计划, o.操作!, o.现在, o.写法 ?? 默认写法(o.批次!, o.依据!));
    const 不符 = await 回读撤(tx, 计划.撤, 计划.现更新);
    if (不符.length) throw new Error(`撤回后回读不一致 ${不符.length} 条，整批回滚（一行没改）：${不符.join(" ")}`);
    return { 计划, 撤了 };
  }, 事务选项);
  return { 状态: "已撤", 名单数, 撤了: 做.撤了, 跳过: 汇跳(做.计划.跳过), 跳过ids: 做.计划.跳过 };
}

/** --check：开开关前只读核对，不写库 */
export async function 跑核对(): Promise<核对结果> {
  return 核对(prisma);
}
