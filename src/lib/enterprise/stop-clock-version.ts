/**
 * 按人停表 · 接收设置版本（T-0423 / 225）：人、生效时刻、当时的开关 + 请假 + 按天例外。
 * 每次改设置（老入口 存本人接收、新入口 存停表设置、请假增删改、按天点亮 / 点灭）在同一事务里追加一行，只追加不改不删；
 * 引擎按时刻分段取版本（stop-clock-engine.ts 走表毫秒分段 / 到点分段），所以改设置不回头改已走的，反复拨开关也不会让钟重新计时。
 * 本文件不 import stop-clock-settings.ts（它 import 本文件）；receive-self.ts 动态引本文件（它先被本文件 import）。
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 认一人, 本人接收key } from "./receive-self";
import { 默认停表设置, type 日历, type 版本, type 日例外, type 请假段, type 停表设置 } from "./stop-clock-engine";

const 认表 = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const 布 = (v: unknown, 默: boolean): boolean => (typeof v === "boolean" ? v : 默);

/** 一格接收表 → 停表设置（老字段原样、新字段缺了就跟老的走） */
export function 认停表设置(格: unknown): 停表设置 {
  const o = 认表(格);
  const 老 = 认一人(格);
  return {
    接收: 老.接收,
    夜间: 布(o.夜间接收, 默认停表设置.夜间),
    周末: 布(o.周末接收, 老.周末假日接收),
    节假日: 布(o.节假日接收, 老.周末假日接收),
    请假: 布(o.请假接收, 默认停表设置.请假),
  };
}

export type 快照 = { 设置: 停表设置; 请假: 请假段[]; 日例外: 日例外; 暂停?: boolean };

const 规范 = (q: 快照): string => JSON.stringify({ 设置: q.设置, 请假: q.请假, 日例外: Object.fromEntries(Object.entries(q.日例外).sort(([x], [y]) => (x < y ? -1 : 1))), 暂停: q.暂停 === true });

const 解 = (s: string): 快照 | null => {
  try {
    const o = 认表(JSON.parse(s));
    const 设 = o.设置 as 停表设置 | undefined;
    if (!设 || typeof 设.接收 !== "boolean") return null;
    return { 设置: 设, 请假: Array.isArray(o.请假) ? (o.请假 as 请假段[]) : [], 日例外: 认表(o.日例外) as 日例外, 暂停: o.暂停 === true };
  } catch { return null; }
};

const 读末版 = (tx: Prisma.TransactionClient, userId: string) =>
  tx.entReceiveVersion.findFirst({ where: { userId }, orderBy: [{ effectiveAt: "desc" }, { createdAt: "desc" }, { id: "desc" }] });

/**
 * 在改设置的事务里、写设置「之前」调：此刻库里的设置 + 请假 + 例外，管理员暂停那格沿用最后一版（没有版本 = 否）。
 * 写完后把它原样交给 追加版本 当「改前快照」。
 */
export async function 取快照(tx: Prisma.TransactionClient, userId: string): Promise<快照> {
  const 行 = await tx.setting.findUnique({ where: { key: 本人接收key } });
  let 表: Record<string, unknown> = {};
  try { 表 = 认表(行 ? JSON.parse(行.value) : {}); } catch { /* 坏了当空 */ }
  const [假, 例, 末] = await Promise.all([
    tx.entReceiveLeave.findMany({ where: { userId }, select: { startDay: true, endDay: true }, orderBy: [{ startDay: "asc" }, { id: "asc" }] }),
    tx.entReceiveDay.findMany({ where: { userId }, select: { day: true, receive: true } }),
    读末版(tx, userId),
  ]);
  return { 设置: 认停表设置(表[userId]), 请假: 假.map((r) => ({ 起: r.startDay, 止: r.endDay })), 日例外: Object.fromEntries(例.map((r) => [r.day, r.receive])), 暂停: (末 && 解(末.snapshot)?.暂停) === true };
}

/**
 * 按人版本缓存（超时转扫一遍用，T-0423 审后⑤；审后2⑤ 统一失效规则）：键 = 人 → 读法 → 结果。只在 带版本缓存 包着的这一遍里有效。
 * 统一规则：同一遍里任何改变这个人停表状态的写入（追加版本——含改设置、请假、按天例外、暂停 / 恢复；同步管理员暂停——含回收满 / 解除 / 撤回收），
 * 写之前和写完都调 失效版本缓存(userId)，这个人的缓存全丢，下一次读重新查库。读的地方不用管。
 */
export const 版本缓存 = new AsyncLocalStorage<Map<string, Map<string, Promise<版本[]>>>>();
export function 失效版本缓存(userId: string): void { 版本缓存.getStore()?.delete(userId); }

/**
 * 在改设置的那个事务里、写完设置之后调：给这个人追加一份版本。
 *   改前 = 写之前 取快照 的结果：这个人没有版本、或最后一版和改前不一样，先补一行改前的（不然第一次改设置会把历史也按新设置重算）；
 *   改后和改前一样（没改到东西，含暂停格）= 什么都不追加；
 *   生效时刻 = max(现在, 最后一版 + 1 毫秒)：两处同时改、后落库的时刻比较早时，最后一版始终是最新的设置；
 *   暂停 = 管理员暂停那一格；不传 = 沿用改前。
 */
export async function 追加版本(tx: Prisma.TransactionClient, userId: string, 现在: Date, 改前?: 快照, 暂停?: boolean): Promise<void> {
  失效版本缓存(userId); // 不管最后追加没追加（早返回也丢）：缓存只是省查询，丢了最多多查一次
  try { await 追加版本写(tx, userId, 现在, 改前, 暂停); } finally { 失效版本缓存(userId); }
}
async function 追加版本写(tx: Prisma.TransactionClient, userId: string, 现在: Date, 改前?: 快照, 暂停?: boolean): Promise<void> {
  const 后 = { ...(await 取快照(tx, userId)) };
  if (暂停 !== undefined) 后.暂停 = 暂停;
  else if (改前) 后.暂停 = 改前.暂停 === true;
  if (改前 && 规范(改前) === 规范(后)) return;
  let 末 = await 读末版(tx, userId);
  if (改前 && !(末 && 解(末.snapshot) && 规范(解(末.snapshot)!) === 规范(改前))) {
    // 改前那行贴在「现在」前 1 毫秒（没有版本时它本来就是 -Infinity 起），改后那行才恰好落在 现在，不吃掉 1 毫秒走表
    const 时 = new Date(Math.max(现在.getTime() - 1, 末 ? 末.effectiveAt.getTime() + 1 : 0));
    await tx.entReceiveVersion.create({ data: { userId, effectiveAt: 时, snapshot: JSON.stringify(改前) } });
    末 = await 读末版(tx, userId);
  }
  const 时 = new Date(Math.max(现在.getTime(), 末 ? 末.effectiveAt.getTime() + 1 : 0));
  await tx.entReceiveVersion.create({ data: { userId, effectiveAt: 时, snapshot: JSON.stringify(后) } });
}

/** 这个人所有已存的版本，按生效时刻排；第一份往前一直有效（-Infinity）。没有任何版本 = 空数组，调用方用现在的设置当单版 */
export async function 读版本们(userId: string, 日历: 日历): Promise<版本[]> {
  return 认版本行(await prisma.entReceiveVersion.findMany({ where: { userId }, orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }, { id: "asc" }] }), 日历);
}
/** 一个人的版本行（已按生效时刻、建行顺序排好）→ 版本表；批量预读和单人读共用 */
export function 认版本行(行: readonly { effectiveAt: Date; snapshot: string }[], 日历: 日历): 版本[] {
  const 出: 版本[] = [];
  for (const r of 行) {
    const 快 = 解(r.snapshot);
    // 管理员暂停那一格 = 这段时间接收按关算（和老的「暂停 = 关」同一口径）
    if (快) 出.push({ 从: 出.length === 0 ? -Infinity : r.effectiveAt.getTime(), 上下文: { 设置: 快.暂停 ? { ...快.设置, 接收: false } : 快.设置, 请假: 快.请假, 日例外: 快.日例外, 日历 } });
  }
  return 出;
}
