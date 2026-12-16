/**
 * 按人停表 · 接收设置版本（T-0423 / 225）：人、生效时刻、当时的开关 + 请假 + 按天例外。
 * 每次改设置（老入口 存本人接收、新入口 存停表设置、请假增删改、按天点亮 / 点灭）在同一事务里追加一行，只追加不改不删；
 * 引擎按时刻分段取版本（stop-clock-engine.ts 走表毫秒分段 / 到点分段），所以改设置不回头改已走的，反复拨开关也不会让钟重新计时。
 * 本文件不 import stop-clock-settings.ts（它 import 本文件）；receive-self.ts 动态引本文件（它先被本文件 import）。
 */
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

type 快照 = { 设置: 停表设置; 请假: 请假段[]; 日例外: 日例外 };

/** 在改设置的那个事务里调：按事务里此刻的接收表 + 请假 + 例外，给这个人追加一份版本（生效时刻 = 现在，注入） */
export async function 追加版本(tx: Prisma.TransactionClient, userId: string, 现在: Date): Promise<void> {
  const 行 = await tx.setting.findUnique({ where: { key: 本人接收key } });
  let 表: Record<string, unknown> = {};
  try { 表 = 认表(行 ? JSON.parse(行.value) : {}); } catch { /* 坏了当空 */ }
  const [假, 例] = await Promise.all([
    tx.entReceiveLeave.findMany({ where: { userId }, select: { startDay: true, endDay: true }, orderBy: [{ startDay: "asc" }, { id: "asc" }] }),
    tx.entReceiveDay.findMany({ where: { userId }, select: { day: true, receive: true } }),
  ]);
  const 快: 快照 = { 设置: 认停表设置(表[userId]), 请假: 假.map((r) => ({ 起: r.startDay, 止: r.endDay })), 日例外: Object.fromEntries(例.map((r) => [r.day, r.receive])) };
  await tx.entReceiveVersion.create({ data: { userId, effectiveAt: 现在, snapshot: JSON.stringify(快) } });
}

const 解 = (s: string): 快照 | null => {
  try {
    const o = 认表(JSON.parse(s));
    const 设 = o.设置 as 停表设置 | undefined;
    if (!设 || typeof 设.接收 !== "boolean") return null;
    return { 设置: 设, 请假: Array.isArray(o.请假) ? (o.请假 as 请假段[]) : [], 日例外: 认表(o.日例外) as 日例外 };
  } catch { return null; }
};

/** 这个人所有已存的版本，按生效时刻排；第一份往前一直有效（-Infinity）。没有任何版本 = 空数组，调用方用现在的设置当单版 */
export async function 读版本们(userId: string, 日历: 日历): Promise<版本[]> {
  const 行 = await prisma.entReceiveVersion.findMany({ where: { userId }, orderBy: [{ effectiveAt: "asc" }, { createdAt: "asc" }, { id: "asc" }] });
  const 出: 版本[] = [];
  for (const r of 行) {
    const 快 = 解(r.snapshot);
    if (快) 出.push({ 从: 出.length === 0 ? -Infinity : r.effectiveAt.getTime(), 上下文: { ...快, 日历 } });
  }
  return 出;
}
