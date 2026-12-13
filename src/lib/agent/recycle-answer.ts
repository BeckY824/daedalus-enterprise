/**
 * 首页 AI 答「几天内回公海」「还有几天被收回」（1214A-ai3）：给 search_customers 用，不另写算法。
 *
 * 回收日、剩余天数一律来自客户列表那一格用的 三态标们（lib/enterprise/tri-state-list.ts：钟上存的最早进公海日，没存的按提醒次数排），
 * 所以和页面「N 天后进公海」同一个数；可见范围 = search_customers 已经算好的 where（和客户页同一套限定层），这里不放宽。
 * 只有「即将回收」（待回收且没被挡）有回收日；沉睡待定、暂缓待收、不计时、驻场暂缓、已在公海、三态没开的，答法写在 说明 里，不给数字。
 * 天数按北京日历日：今天由调用方注入（默认 beijingDay(new Date())，测试用固定时钟）。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { beijingDay } from "@/lib/business-clock";
import { 分段查 } from "@/lib/sql-chunk";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 三态界面开着, 三态标们 } from "@/lib/enterprise/tri-state-list";
import { 三态叫法, 三态标说明, type 三态标 } from "@/lib/enterprise/tri-state-label";

/** 一次最多核多少位「即将回收」的客户（超了照实说被截断，不假装数全） */
export const 回收候选上限 = 3000;
/** 答案里最多列几行（同 search_customers 的 30） */
export const 回收列出上限 = 30;

export type 回收答 = {
  /** 正常跟进 / 沉睡待定 / 即将回收 / 暂缓待收 / 不计时 / 驻场暂缓 / 已在公海 / 没开客户回收 */
  状态: string;
  /** 即将回收才有，YYYY-MM-DD（北京日）；已到天数、等提醒发够的没有确切日期，不编 */
  回收日: string | null;
  /** 即将回收才有，≥0 的整数 */
  剩余天数: number | null;
  说明: string;
};

export const 回收没开答: 回收答 = { 状态: "没开客户回收", 回收日: null, 剩余天数: null, 说明: "这家没开客户回收，客户不会按时间自动进公海，没有回收日" };

/** 一位客户的答案：标 = 三态标们 给的（活跃、公海的没有） */
export function 回收答之(标: 三态标 | undefined, 在公海: boolean, 今天: string): 回收答 {
  if (在公海) return { 状态: "已在公海", 回收日: null, 剩余天数: null, 说明: "已经在公海里，没有回收倒计时" };
  if (!标) return { 状态: 三态叫法.活跃, 回收日: null, 剩余天数: null, 说明: `${三态叫法.活跃}：还没进入回收倒计时，没有回收日` };
  if (标.态 === "待回收") {
    const n = 标.几天后进公海;
    if (n === undefined) return { 状态: 三态叫法.待回收, 回收日: null, 剩余天数: null, 说明: 三态标说明(标) };
    if (n > 0) return { 状态: 三态叫法.待回收, 回收日: 加天(今天, n), 剩余天数: n, 说明: 三态标说明(标) };
    return { 状态: 三态叫法.待回收, 回收日: null, 剩余天数: 0, 说明: 三态标说明(标) };
  }
  if (标.态 === "沉睡") return { 状态: 三态叫法.沉睡, 回收日: null, 剩余天数: null, 说明: "沉睡待定：还没到即将回收，现在算不出回收日" };
  if (标.态 === "暂缓回收中") return { 状态: 三态叫法.暂缓回收中, 回收日: null, 剩余天数: null, 说明: "暂缓待收：先不回收，等条线总管理裁决，没有回收日" };
  return { 状态: 标.态, 回收日: null, 剩余天数: null, 说明: 三态标说明(标) };
}

type 行 = { id: string; salesOwnerId?: string | null; 在公海?: boolean };

/** 这些客户的标（一段 500 位，同客户页一页一次查的做法，分段拼起来）；三态没开 = 开 false */
export async function 回收标们(行们: readonly 行[], 今天: string = beijingDay(new Date())): Promise<{ 开: boolean; 标: Record<string, 三态标> }> {
  if (!(await 三态界面开着())) return { 开: false, 标: {} };
  const 规则 = (await 生效组织规则()).三态;
  const 对 = await 分段查(行们.filter((r) => !r.在公海), async (段) => Object.entries(await 三态标们(段.map((r) => ({ id: r.id, salesOwnerId: r.salesOwnerId ?? undefined, 在公海: false })), 规则, 今天)));
  return { 开: true, 标: Object.fromEntries(对) };
}

/** 给一批行逐位配答案（行已经是 search_customers 看得到的那几位） */
export async function 回收答们(行们: readonly 行[], 今天: string = beijingDay(new Date())): Promise<Map<string, 回收答>> {
  const { 开, 标 } = await 回收标们(行们, 今天);
  return new Map(行们.map((r) => [r.id, 开 ? 回收答之(标[r.id], !!r.在公海, 今天) : 回收没开答]));
}

export type 回收匹配 = { 开: boolean; 匹配: { id: string; salesOwnerId: string | null; 剩余天数: number; 回收日: string | null }[]; 截断: boolean };

/**
 * 「N 天内回公海」：在 where（search_customers 已按可见范围和别的条件算好的）里，找即将回收（待回收、没被挡）、
 * 按列表同一个算法剩余 ≤ N 天的客户，按剩余天数从近到远排。N 不给 = 全部即将回收的（只排序、计数）。
 * 剩余 0 = 已到进公海的天数、等提醒发够（页面写「马上进公海」），算在任何 N 里
 */
export async function 回收匹配们(where: Prisma.CustomerWhereInput, 天内: number | null, 今天: string = beijingDay(new Date())): Promise<回收匹配> {
  if (!(await 三态界面开着())) return { 开: false, 匹配: [], 截断: false };
  const 候选 = await prisma.customer.findMany({
    where: { AND: [where, { entClock: { is: { state: "待回收", blocked: false } } }] },
    select: { id: true, salesOwnerId: true },
    orderBy: { id: "asc" },
    take: 回收候选上限 + 1,
  });
  const 截断 = 候选.length > 回收候选上限;
  const 核 = 截断 ? 候选.slice(0, 回收候选上限) : 候选;
  const { 标 } = await 回收标们(核.map((r) => ({ id: r.id, salesOwnerId: r.salesOwnerId, 在公海: false })), 今天);
  const 匹配 = 核.flatMap((r) => {
    const 答 = 回收答之(标[r.id], false, 今天);
    if (答.状态 !== 三态叫法.待回收 || 答.剩余天数 === null) return [];
    if (天内 !== null && 答.剩余天数 > 天内) return [];
    return [{ id: r.id, salesOwnerId: r.salesOwnerId, 剩余天数: 答.剩余天数, 回收日: 答.回收日 }];
  });
  匹配.sort((a, b) => a.剩余天数 - b.剩余天数 || (a.id < b.id ? -1 : 1));
  return { 开: true, 匹配, 截断 };
}

/** 认入参：recycleWithinDays 0–3650 的整数；不是数字 / 越界 = 无效 */
export function 认回收天内(v: unknown): number | null | "无效" {
  if (v === undefined || v === null || v === "") return null;
  const n = typeof v === "number" ? v : /^\d{1,4}$/.test(String(v).trim()) ? Number(String(v).trim()) : NaN;
  return Number.isInteger(n) && n >= 0 && n <= 3650 ? n : "无效";
}
