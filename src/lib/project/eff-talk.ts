import { beijingDay } from "@/lib/business-clock";
import type { 组织 } from "@/lib/enterprise/org";

/**
 * 复盘页「沟通」页签里的「有效沟通」一档（T-0206，E-1137 第五节）：每位销售每周记了多少条跟进，直接写「有效 X 条、无效 Y 条」，不算百分比；
 * 另一块是超时被自动转走的条数按周走势。本文件只放纯函数（周怎么划、分组怎么认、地址栏怎么读、行怎么拼），取数在 eff-talk-db.ts。
 *
 * 周 = 北京时间周一 00:00 起的七天（跨零点、跨年都按北京日历日算，不手写加 8 小时）；最后一周是「本周」，到现在为止。
 * 地址栏：tv=eff  ew=4|8|12（最近几周，默认 8）  eg=组长 id（一组一组看，不给 = 全部）
 *        eo=某人 id  ek=某一周的周一日期（不给 = 整个区间）  es=ok|bad（有效 / 无效）  p=页码 → 钻取某人的沟通
 */

export const 周数们 = [4, 8, 12] as const;
export const 默认周数 = 8;
export const 读周数 = (v?: string): number => ((周数们 as readonly number[]).includes(Number(v)) ? Number(v) : 默认周数);
export const 读状态 = (v?: string): "ok" | "bad" | "" => (v === "ok" || v === "bad" ? v : "");

const 日 = /^\d{4}-\d{2}-\d{2}$/;
/** YYYY-MM-DD 加减几个日历日（纯日历运算，不碰时区） */
export function 加天(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}
const 星期几 = (day: string): number => new Date(`${day}T00:00:00Z`).getUTCDay();
/** 这一瞬间所在的北京周的周一（YYYY-MM-DD） */
export const 周一of = (at: Date): string => { const d = beijingDay(at); return 加天(d, -((星期几(d) + 6) % 7)); };

export type 周 = {
  /** 周一的北京日期 */
  起: string;
  /** 轴上的短写法 M-D */
  标: string;
  /** 这一周的真实起止瞬间：始 含、止 不含（下周一北京零点） */
  始: Date;
  止: Date;
};
const 零点 = (day: string): Date => new Date(`${day}T00:00:00+08:00`);
/** 最近 n 周，老的在前、本周在最后 */
export function 最近几周(now: Date, n: number): 周[] {
  const 本 = 周一of(now);
  return Array.from({ length: n }, (_, i) => {
    const 起 = 加天(本, -7 * (n - 1 - i));
    return { 起, 标: `${Number(起.slice(5, 7))}-${Number(起.slice(8, 10))}`, 始: 零点(起), 止: 零点(加天(起, 7)) };
  });
}
/** 地址栏的周一日期只认区间里有的那几周，别的当没选 */
export const 读哪一周 = (v: string | undefined, 周们: readonly 周[]): string => (v && 日.test(v) && 周们.some((w) => w.起 === v) ? v : "");

/* ───────── 组：一位销售管理加 TA 带的下属 ───────── */

/** 这个人在哪一组：自己是销售管理 = 自己那一组；直属上级是销售管理 = 上级那一组；别的 = null（未分组）。停用的人不在组织里，也是 null */
export function 组长of(org: 组织, id: string): string | null {
  const m = org.成员.get(id);
  if (!m) return null;
  if (m.角色们.includes("sales_mgr")) return id;
  const 上 = m.managerId ? org.成员.get(m.managerId) : undefined;
  return 上?.角色们.includes("sales_mgr") ? 上.userId : null;
}
/** 能看到的人里有哪些组（组长 id）；谁 = undefined 是不限人 */
export function 看得到的组们(org: 组织, 谁: readonly string[] | undefined): string[] {
  const 出 = new Set<string>();
  for (const id of 谁 ?? org.成员.keys()) { const g = 组长of(org, id); if (g) 出.add(g); }
  return [...出];
}
/** 选了某一组：范围收成「原范围 ∩ 这一组的人」；组长 id 不在能看的组里 = 当没选（地址栏乱填不扩大范围） */
export function 收到这一组(org: 组织, 谁: readonly string[] | undefined, 组: string | undefined): { 谁: readonly string[] | undefined; 组: string } {
  if (!组 || !看得到的组们(org, 谁).includes(组)) return { 谁, 组: "" };
  const 组员 = [...org.成员.keys()].filter((id) => 组长of(org, id) === 组);
  return { 谁: 谁 ? 组员.filter((id) => 谁.includes(id)) : 组员, 组 };
}

/* ───────── 拼行 ───────── */

export type 格 = { 有效: number; 无效: number; 转走: number };
export const 空格 = (): 格 => ({ 有效: 0, 无效: 0, 转走: 0 });
export type 人行 = { id: string; 名: string; 组: string; 各周: 格[]; 合计: 格 };
export type 有效沟通数 = { 周们: 周[]; 人们: 人行[]; 周合计: 格[]; 合计: 格; 组选项: { value: string; label: string }[]; 当前组: string };
/** 每周 × 每人的数：计数们[周下标] = Map<人 id, 条数> */
export type 周计数 = { 有效: Map<string, number>[]; 无效: Map<string, number>[]; 转走: Map<string, number>[] };

/** 把按周分好的计数拼成人行：要摆的人（范围里的人，没数也摆，写「—」）∪ 有数的人；组长排前面、同组挨着、未分组最后，组内按有效数多到少 */
export function 拼人行(
  周们: readonly 周[], 计数: 周计数, 要摆的人: readonly string[], 名们: ReadonlyMap<string, string>, 组名们: ReadonlyMap<string, string>, 组of: (id: string) => string | null,
): { 人们: 人行[]; 周合计: 格[]; 合计: 格 } {
  const ids = new Set(要摆的人);
  for (const 类 of ["有效", "无效", "转走"] as const) for (const m of 计数[类]) for (const id of m.keys()) ids.add(id);
  const 人们: 人行[] = [...ids].map((id) => {
    const 各周 = 周们.map((_, i) => ({ 有效: 计数.有效[i]?.get(id) ?? 0, 无效: 计数.无效[i]?.get(id) ?? 0, 转走: 计数.转走[i]?.get(id) ?? 0 }));
    const 合计 = 各周.reduce((s, g) => ({ 有效: s.有效 + g.有效, 无效: s.无效 + g.无效, 转走: s.转走 + g.转走 }), 空格());
    const g = 组of(id);
    return { id, 名: 名们.get(id) ?? "—", 组: g ? (组名们.get(g) ?? "") : "", 各周, 合计 };
  });
  const 排 = (a: 人行) => (a.组 ? 0 : 1);
  人们.sort((a, b) => 排(a) - 排(b) || a.组.localeCompare(b.组, "zh-CN") || b.合计.有效 - a.合计.有效 || a.名.localeCompare(b.名, "zh-CN") || a.id.localeCompare(b.id));
  const 周合计 = 周们.map((_, i) => 人们.reduce((s, r) => ({ 有效: s.有效 + r.各周[i].有效, 无效: s.无效 + r.各周[i].无效, 转走: s.转走 + r.各周[i].转走 }), 空格()));
  const 合计 = 周合计.reduce((s, g) => ({ 有效: s.有效 + g.有效, 无效: s.无效 + g.无效, 转走: s.转走 + g.转走 }), 空格());
  return { 人们, 周合计, 合计 };
}

/** 「有效 X 条、无效 Y 条」：两个数都是 0 写「—」（没记过 ≠ 记了 0 条的占位） */
export const 数的写法 = (g: { 有效: number; 无效: number }): string => (g.有效 || g.无效 ? `有效 ${g.有效.toLocaleString("zh-CN")} 条、无效 ${g.无效.toLocaleString("zh-CN")} 条` : "—");
