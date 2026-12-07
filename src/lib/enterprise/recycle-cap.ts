/**
 * E-926 一：被系统收回的次数到了上限 → 暂停接收（Even 12-07 提）。
 * 设置、事件、解除时刻都存 Setting 表（不迁移）；暂停标记不写进 P-转-44 的三态（那份市场管理手拨），
 * 而是每次现算：设置 + 事件 + 解除时刻 + 注入的「现在」。
 *
 * 计次（只算启用之后的，起点 = 设置首次存上限那一刻，存在 启用于 里，不写死日期）：
 *   超时 = 超时未跟进自动转走（每项目每次）+ 按节点超时收回进公海（每项目每次），记原负责人
 *   沉睡 = 三态沉睡期满自动进客户公海（每客户每次），记原负责人
 * 撤销扣回：按 对象key 删事件。手动放公海、改分、离职交接、转让不记。
 * 周期三选一（默认自然月，北京月初起算）：month / rolling30 / all；系统管理员可提前解除（只在解除那刻之后的次数才算）。
 */
import { getSetting, setSetting } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { invalidateSettingsCache } from "@/lib/settings";
import { beijingWallClock } from "@/lib/business-clock";
import { notify } from "./notify";

export type 回收种 = "超时" | "沉睡";
export type 统计周期 = "month" | "rolling30" | "all";
export type 回收上限设置 = {
  超时: number | null;
  沉睡: number | null;
  周期: 统计周期;
  /** 暂停期间本人能不能自己去公海领（第 2 题，默认能） */
  能自领公海: boolean;
  /** 设置里首次存了上限的时刻（ISO）；之前的回收不算 */
  启用于: string | null;
};
export type 回收事件 = { userId: string; 种: 回收种; 对象: string; at: string };

export const 回收上限key = "enterprise.recycle_cap";
export const 回收事件key = "enterprise.recycle_cap.events";
export const 回收解除key = "enterprise.recycle_cap.released";
const 事件保留天 = 400;
const 日 = 24 * 3600 * 1000;

export const 默认回收上限: 回收上限设置 = { 超时: null, 沉睡: null, 周期: "month", 能自领公海: true, 启用于: null };

const 认次数 = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 999 ? v : null);

export function 认回收上限(v: unknown): 回收上限设置 {
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const 周期 = o.周期 === "rolling30" || o.周期 === "all" ? o.周期 : "month";
  const 启用于 = typeof o.启用于 === "string" && !Number.isNaN(Date.parse(o.启用于)) ? o.启用于 : null;
  return { 超时: 认次数(o.超时), 沉睡: 认次数(o.沉睡), 周期, 能自领公海: o.能自领公海 !== false, 启用于 };
}

export async function 读回收上限(): Promise<回收上限设置> {
  return 认回收上限(await getSetting<unknown>(回收上限key));
}

/** 存设置（系统管理员；调用方查权限）。首次存了任一格次数时记启用时刻，之后不动（改上限不翻旧账也不重置起点） */
export async function 存回收上限(新: Pick<回收上限设置, "超时" | "沉睡" | "周期" | "能自领公海">, 现在: Date = new Date()): Promise<回收上限设置> {
  const 旧 = await 读回收上限();
  const 有上限 = 认次数(新.超时) !== null || 认次数(新.沉睡) !== null;
  const 出: 回收上限设置 = {
    超时: 认次数(新.超时), 沉睡: 认次数(新.沉睡), 周期: 新.周期 === "rolling30" || 新.周期 === "all" ? 新.周期 : "month",
    能自领公海: 新.能自领公海 !== false,
    启用于: 旧.启用于 ?? (有上限 ? 现在.toISOString() : null),
  };
  await setSetting(回收上限key, 出);
  return 出;
}

async function 读事件(): Promise<回收事件[]> {
  const v = await getSetting<unknown>(回收事件key);
  if (!Array.isArray(v)) return [];
  return v.filter((e): e is 回收事件 => !!e && typeof e === "object" && typeof (e as 回收事件).userId === "string" && ((e as 回收事件).种 === "超时" || (e as 回收事件).种 === "沉睡") && typeof (e as 回收事件).对象 === "string" && typeof (e as 回收事件).at === "string");
}
async function 读解除(): Promise<Record<string, string>> {
  const v = await getSetting<unknown>(回收解除key);
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string>) : {};
}

/** 这个周期从什么时刻开始数（北京自然月：当月 1 日 0 点） */
export function 周期起点(周期: 统计周期, 现在: Date): Date {
  if (周期 === "all") return new Date(0);
  if (周期 === "rolling30") return new Date(现在.getTime() - 30 * 日);
  const 墙 = beijingWallClock(现在);
  return new Date(Date.UTC(墙.getUTCFullYear(), 墙.getUTCMonth(), 1) - 8 * 3600 * 1000);
}

export type 回收次数 = { 超时: number; 沉睡: number };
export function 算次数(设: 回收上限设置, 事件们: readonly 回收事件[], 解除表: Record<string, string>, userId: string, 现在: Date): 回收次数 {
  const 出 = { 超时: 0, 沉睡: 0 };
  if (!设.启用于) return 出;
  const 起 = Math.max(Date.parse(设.启用于), 周期起点(设.周期, 现在).getTime(), 解除表[userId] ? Date.parse(解除表[userId]) : 0);
  for (const e of 事件们) {
    if (e.userId !== userId) continue;
    const t = Date.parse(e.at);
    if (t >= 起 && t <= 现在.getTime()) 出[e.种]++;
  }
  return 出;
}
export const 到顶了 = (设: 回收上限设置, n: 回收次数): boolean => (设.超时 !== null && n.超时 >= 设.超时) || (设.沉睡 !== null && n.沉睡 >= 设.沉睡);
const 差一次 = (设: 回收上限设置, n: 回收次数): boolean => !到顶了(设, n) && ((设.超时 !== null && n.超时 === 设.超时 - 1) || (设.沉睡 !== null && n.沉睡 === 设.沉睡 - 1));

/** 现在谁因为回收次数已满在暂停接收 */
export async function 回收暂停们(现在: Date = new Date()): Promise<Map<string, 回收次数>> {
  const 出 = new Map<string, 回收次数>();
  const 设 = await 读回收上限();
  if (!设.启用于 || (设.超时 === null && 设.沉睡 === null)) return 出;
  const [事件们, 解除表] = await Promise.all([读事件(), 读解除()]);
  for (const id of new Set(事件们.map((e) => e.userId))) {
    const n = 算次数(设, 事件们, 解除表, id, 现在);
    if (到顶了(设, n)) 出.set(id, n);
  }
  return 出;
}
export async function 回收暂停了(userId: string, 现在: Date = new Date()): Promise<boolean> {
  return (await 回收暂停们(现在)).has(userId);
}

export const 暂停接收话 = (名?: string | null) => `${名 ? `「${名}」` : "他"}回收次数已满，暂停接收`;
export const 参与状态暂停话 = "暂停（回收次数已满）";

/** 能不能接收（分配 / 转让 / 交接）：null = 能；已满 = 提示话 */
export async function 回收暂停问题(userId: string, 现在: Date = new Date()): Promise<string | null> {
  if (!(await 回收暂停了(userId, 现在))) return null;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }).catch(() => null);
  return 暂停接收话(u?.name);
}

/** 暂停期间本人能不能自己去公海领（设置开关；没暂停一律能） */
export async function 公海自领问题(userId: string, 现在: Date = new Date()): Promise<string | null> {
  const 设 = await 读回收上限();
  if (设.能自领公海) return null;
  return (await 回收暂停了(userId, 现在)) ? "你的回收次数已满，暂停接收，暂时不能自己去公海领取" : null;
}

/** 系统管理员提前解除：此刻之前的次数不再算 */
export async function 解除回收暂停(userId: string, 现在: Date = new Date()): Promise<void> {
  await 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 回收解除key } });
    let 原: Record<string, string> = {};
    try { const v: unknown = 行 ? JSON.parse(行.value) : {}; if (v && typeof v === "object" && !Array.isArray(v)) 原 = v as Record<string, string>; } catch { /* 坏了当空 */ }
    const value = JSON.stringify({ ...原, [userId]: 现在.toISOString() });
    await tx.setting.upsert({ where: { key: 回收解除key }, update: { value }, create: { key: 回收解除key, value } });
  });
  invalidateSettingsCache();
}

/**
 * 记一次被收回（原负责人 userId）。同一对象 key 已记过不重复记。没启用上限（启用于 空）也先记，起点之前的不算。
 * 记完判：差一次提醒本人；到了本人 + 直属上级 + 系统管理员站内（飞书走 notify 现成通道）。失败只打日志，不挡收回本身
 */
export async function 记回收(userId: string, 种: 回收种, 对象: string, 现在: Date = new Date()): Promise<void> {
  try {
    const 新 = await 查完再写(async (tx) => {
      const 行 = await tx.setting.findUnique({ where: { key: 回收事件key } });
      let 原: 回收事件[] = [];
      try { const v: unknown = 行 ? JSON.parse(行.value) : []; if (Array.isArray(v)) 原 = v as 回收事件[]; } catch { /* 坏了当空 */ }
      if (原.some((e) => e.对象 === 对象 && e.种 === 种 && e.userId === userId)) return false;
      const 留 = 现在.getTime() - 事件保留天 * 日;
      const 新们 = [...原.filter((e) => Date.parse(e.at) >= 留), { userId, 种, 对象, at: 现在.toISOString() }];
      const value = JSON.stringify(新们);
      await tx.setting.upsert({ where: { key: 回收事件key }, update: { value }, create: { key: 回收事件key, value } });
      return true;
    });
    if (!新) return;
    invalidateSettingsCache();
    await 通知本次(userId, 现在);
  } catch (e) {
    console.warn("[回收次数] 没记上：", e instanceof Error ? e.message : e);
  }
}

/** 收回被撤销：这一次扣回（按对象 key 前缀删，key 形如 overdue:项目id:时刻） */
export async function 撤回收(对象前缀: string): Promise<void> {
  try {
    await 查完再写(async (tx) => {
      const 行 = await tx.setting.findUnique({ where: { key: 回收事件key } });
      if (!行) return;
      let 原: 回收事件[] = [];
      try { const v: unknown = JSON.parse(行.value); if (Array.isArray(v)) 原 = v as 回收事件[]; } catch { return; }
      const 新们 = 原.filter((e) => !e.对象.startsWith(对象前缀));
      if (新们.length === 原.length) return;
      await tx.setting.update({ where: { key: 回收事件key }, data: { value: JSON.stringify(新们) } });
    });
    invalidateSettingsCache();
  } catch (e) {
    console.warn("[回收次数] 没扣回：", e instanceof Error ? e.message : e);
  }
}

async function 通知本次(userId: string, 现在: Date): Promise<void> {
  const 设 = await 读回收上限();
  if (!设.启用于) return;
  const [事件们, 解除表] = await Promise.all([读事件(), 读解除()]);
  const n = 算次数(设, 事件们, 解除表, userId, 现在);
  const 轮 = `${设.周期}-${现在.toISOString().slice(0, 7)}`;
  if (差一次(设, n)) {
    await notify([userId], { kind: "回收次数", title: "再被系统收回 1 次，你的回收次数就满了，满了会暂停接收新的分配和转让", link: "/", key: `recap-near:${userId}:${轮}:${n.超时}-${n.沉睡}` });
    return;
  }
  if (!到顶了(设, n)) return;
  const { 读组织 } = await import("./org");
  const { 直属上级of } = await import("./org-core");
  const { 系统管理员们 } = await import("./tri-state-people");
  const org = await 读组织();
  const 名 = (await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? "同事";
  await notify([userId, 直属上级of(org, userId), ...系统管理员们(org)], {
    kind: "回收次数", title: `${名}被系统收回的次数已满，暂停接收新的分配和转让`,
    body: 设.周期 === "all" ? "不会自动恢复，请系统管理员在设置里解除" : "下个统计周期自动恢复，系统管理员也可以在设置里提前解除", link: "/",
    key: `recap-full:${userId}:${轮}:${n.超时}-${n.沉睡}`,
  });
}
