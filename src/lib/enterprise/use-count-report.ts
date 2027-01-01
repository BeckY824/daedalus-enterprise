/**
 * 设置 → 功能使用情况（T-0741）：每个功能最近几周几个人用、几次、状态。只给系统管理员；只读，不写库。
 *
 * 口径只有一份：运行时直接读 scripts/sql/use-count-all.sql（总控每周手工跑的就是它），只把开头 cfg 那一行的「几周、现在几点」换成参数，
 * 别的一字不改——功能映射、周怎么分、谁不算人、状态怎么定都在那份 SQL 里，这里不写第二份。不做成 TS 常量或生成文件：
 * 那样仓库里有两份，改了 SQL 忘了重新生成就对不上。文件随镜像走（next.config.ts 的 outputFileTracingIncludes + Dockerfile）。
 *
 * 只到功能这一层：不查、不回是谁用的，也不回英文键名。
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import type { PrismaClient } from "@/generated/prisma";
import { beijingDay } from "@/lib/business-clock";
import { prisma } from "@/lib/prisma";
import { 只读跑固定SQL, type 固定SQL } from "@/lib/read-pool";
import { 权限组织 } from "@/lib/biz-core/org";
import { 是系统管理员, 能进设置 } from "@/lib/biz-core/permissions";
import type { 组织 } from "@/lib/project-core/org-core";
import { 功能中文名 } from "./use-count-names";
import { 周数选项, 默认周数, 状态们, type 功能使用结果, type 功能使用行 } from "./use-count-weeks";

export const 只有系统管理员能看功能使用 = "只有系统管理员能看功能使用情况";
export const 功能使用读不到 = "功能使用情况暂时读不到，请稍后再试";
export const SQL文件 = path.join(process.cwd(), "scripts/sql/use-count-all.sql");
/** SQL 里唯一会被换的一处；那边改了这一行，这里要同步（找不到就报读不到，不会悄悄按 26 周算） */
export const 参数行 = `cfg("weeks_max", "now_at") AS (SELECT 26, 'now')`;
/** 同一个周数五分钟内只查一次：计数本来就攒五分钟才落库（use-count.ts 刷入间隔），再勤也看不到新数 */
export const 缓存毫秒 = 5 * 60_000;

type 库 = Pick<PrismaClient, "$queryRawUnsafe">;
type 谁 = { id: string; role?: string | null };
type 结果 = { ok: true; 数据: 功能使用结果 } | { ok: false; error: string };
type 原行 = { week_start: string; feature: string; people: number | bigint; times: number | bigint; status: string };

const 缓存 = new Map<string, { 到: number; 数据: Promise<功能使用结果> }>();
export const 忘掉功能使用缓存 = () => 缓存.clear();

let 语句: 固定SQL | null = null;
export function 页面SQL(): 固定SQL {
  if (语句) return 语句;
  const 段 = readFileSync(SQL文件, "utf8").replace(/^--.*$/gm, "").trim().replace(/;$/, "").split(参数行);
  if (段.length !== 2) throw new Error("use-count-all.sql 里的参数行对不上");
  return (语句 = 段.join(参数行.replace("SELECT 26, 'now'", "SELECT ?, ?")) as 固定SQL);
}

/** 设置页入口（SettingsBody）和动作共用的一处条件：系统管理员，且没勾「不管设置」；非企业版 = 不能 */
export async function 能看功能使用(me: 谁, org?: 组织 | null): Promise<boolean> {
  const o = org === undefined ? await 权限组织() : org; // 非企业版 = null
  return !!o && 是系统管理员(me, o) && 能进设置(me, o);
}

async function 查(db: 库, 周数: number, 现在: Date): Promise<功能使用结果> {
  const 参数 = [周数, 现在.toISOString().slice(0, 19).replace("T", " ")] as const;
  // 全站的库走专用只读连接，这一两秒不占唯一的写连接；只读通道关着、或者传进来的是别的库，就用传进来的
  const 原 = (db === prisma ? await 只读跑固定SQL<原行[]>(页面SQL(), ...参数) : null) ?? (await db.$queryRawUnsafe<原行[]>(页面SQL(), ...参数));
  const 周们 = [...new Set(原.map((r) => r.week_start))].sort().reverse();
  const 功能们 = new Map<string, 功能使用行>();
  for (const r of 原) {
    let 行 = 功能们.get(r.feature);
    if (!行) 功能们.set(r.feature, (行 = { 名: 功能中文名(r.feature), 状态: "没人用", 周: 周们.map(() => ({ 人: 0, 次: 0 })) }));
    行.周[周们.indexOf(r.week_start)] = { 人: Number(r.people), 次: Number(r.times) };
    // 每周的状态是 SQL 定的；这几周里有一周有人用就是在用
    if (r.status === "有人用") 行.状态 = "在用";
    else if (r.status === "没打开" && 行.状态 !== "在用") 行.状态 = "没打开";
  }
  const 总次 = (x: 功能使用行) => x.周.reduce((a, w) => a + w.次, 0);
  return { 周们, 行们: [...功能们.values()].sort((a, b) => 状态们.indexOf(a.状态) - 状态们.indexOf(b.状态) || 总次(b) - 总次(a) || a.名.localeCompare(b.名, "zh-CN")) };
}

export async function 读功能使用(db: 库, me: 谁, 周数: number, 现在: Date = new Date()): Promise<结果> {
  try {
    if (!(await 能看功能使用(me))) return { ok: false, error: 只有系统管理员能看功能使用 };
    const n = 周数选项.find((x) => x === 周数) ?? 默认周数;
    const 键 = `${n}|${beijingDay(现在)}`;
    let 有 = 缓存.get(键);
    if (!有 || 有.到 <= 现在.getTime()) {
      for (const k of 缓存.keys()) if (!k.endsWith(`|${beijingDay(现在)}`)) 缓存.delete(k); // 换了日子，旧的不留
      有 = { 到: 现在.getTime() + 缓存毫秒, 数据: 查(db, n, 现在) };
      缓存.set(键, 有);
      有.数据.catch(() => 缓存.delete(键));
    }
    return { ok: true, 数据: await 有.数据 };
  } catch (e) {
    console.error("[功能使用情况] 读失败", e instanceof Error ? e.message : e);
    return { ok: false, error: 功能使用读不到 };
  }
}
