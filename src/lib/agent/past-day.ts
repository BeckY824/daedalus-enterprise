/**
 * 计划卡上的日期早于今天（T-1233）：清空，让人在卡上补。只管计划卡的日期栏；沟通记录、寄样、交期这些字一个字不动。
 * 跨年时模型会把年份写成今年（年底说「下周三」写成今年 1 月）：加一年就落在今天起 180 天内的，是年份写错，改正，不清空。
 */
import { AsyncLocalStorage } from "node:async_hooks";
import dayjs from "dayjs";
import { 给AI日期 } from "@/lib/ai-date";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

/** 前些天的旧聊天（压缩包）：过去的日子就是过去的，不往明年改，照旧清空（T-1255） */
const 不加年 = new AsyncLocalStorage<true>();
export const 按旧聊天拟 = <T>(跑: () => T): T => 不加年.run(true, 跑);
export const 在旧聊天里 = (): boolean => !!不加年.getStore();

/** 飞书打字发的待办：清掉过去日子时把原日子记在卡上，卡片好说明这条没记（T-1471） */
const 留过期 = new AsyncLocalStorage<true>();
export const 记过期 = <T>(跑: () => T): T => 留过期.run(true, 跑);

/** 计划落在北京哪一天：只写了日期的照字面，带时刻的换成北京日；没填 = 空串 */
const 计划日 = (v: unknown): string => (typeof v !== "string" || !v ? "" : /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : (时刻转北京墙钟(new Date(v))?.slice(0, 10) ?? ""));

/** 同一位客户同一天已经拟过下次计划（T-1364：不同日期的事各留一张，同一件事说两遍仍只一张） */
export function 同天计划卡<T extends object>(已有: readonly T[], 卡: object): T | undefined {
  const 新 = 卡 as { customerId?: unknown; plannedAt?: unknown; 过期日?: unknown };
  return 已有.find((x) => { const p = x as { kind?: unknown; customerId?: unknown; plannedAt?: unknown; 过期日?: unknown }; return p.kind === "add_plan" && p.customerId === 新.customerId && 计划日(p.plannedAt || p.过期日) === 计划日(新.plannedAt || 新.过期日); });
}

export function 去过期日子<T extends object>(卡: T, 今天 = dayjs()): { 卡: T; 注?: string } {
  const { kind, plannedAt } = 卡 as { kind?: unknown; plannedAt?: unknown };
  if (kind !== "add_plan" || typeof plannedAt !== "string" || !plannedAt) return { 卡 };
  // 只写了日期的照字面比；带时刻的换成北京日
  const 那天 = /^\d{4}-\d{2}-\d{2}$/.test(plannedAt) ? plannedAt : 时刻转北京墙钟(new Date(plannedAt))?.slice(0, 10);
  const 今日 = 时刻转北京墙钟(今天.toDate())!.slice(0, 10);
  if (!那天 || 那天 >= 今日) return { 卡 };
  const 明年 = `${Number(那天.slice(0, 4)) + 1}${那天.slice(4)}`;
  const 隔几天 = dayjs(明年).diff(dayjs(今日), "day");
  if (!不加年.getStore() && 明年 >= 今日 && 隔几天 <= 180) return { 卡: { ...卡, plannedAt: plannedAt.replace(/^\d{4}/, (y) => String(Number(y) + 1)) }, 注: `计划日期的年份已改正为 ${明年}；回答里照这个日期说` };
  return { 卡: { ...卡, plannedAt: "", ...(留过期.getStore() ? { 过期日: plannedAt } : {}) }, 注: `计划日期 ${给AI日期(那天, { 今: 今日 })} 早于今天，卡上的时间已清空、让人在卡上补；回答里照实这么说，问一句指的是哪一天` };
}
