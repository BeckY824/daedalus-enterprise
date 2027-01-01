/**
 * E-926 一：被系统收回的次数到了上限 → 暂停接收（Even 12-07 提）。
 * 设置、事件、解除时刻都存 Setting 表（不迁移）；暂停标记不写进 P-转-44 的三态（那份市场管理手拨），
 * 而是每次现算：设置 + 事件 + 解除时刻 + 注入的「现在」。
 *
 * 计次（只算启用之后的，起点 = 设置首次存上限那一刻，存在 启用于 里，不写死日期）：
 *   超时 = 超时未跟进自动转走（每项目每次）+ 按节点超时收回进公海（每项目每次），记原负责人
 *   沉睡 = 三态沉睡期满自动进客户公海（每客户每次），记原负责人
 * 现有撤销入口都撤不了系统收回（只认本人、本线同事刚做的那一下），所以收回后次数不扣回；重新领走、另外分配回来的也不扣。手动放公海、改分、离职交接、转让不记。
 * 按自然月数（北京月初起算、每月归零，跨月不补次数）；某个自然月里任一格数满 = 暂停，一直停到有人手动确认恢复，不自动恢复（Even E-928）。
 * 谁能确认恢复：被暂停者的直属上级；没有直属上级或上级已停用 / 离职 = 系统管理员兜底；市场管理不能。恢复后从恢复那一刻起当月重新数。
 */
import { getSetting } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { 查完再写 } from "@/lib/check-then-write";
import { invalidateSettingsCache } from "@/lib/settings";
import { beijingWallClock } from "@/lib/business-clock";
import { notify } from "./notify";
import { 本人不接收问题, 本人自领问题 } from "./receive-self"; import { type 接收方式 } from "@/lib/biz-core/receive-way";
import { 直属上级of, 是系统管理员of, type 组织 } from "@/lib/project-core/org-core";

export type 回收种 = "超时" | "沉睡";
export type 回收上限设置 = {
  超时: number | null;
  沉睡: number | null;
  /** 暂停期间本人能不能自己去公海领（Even 选 B：默认不能） */
  能自领公海: boolean;
  /** 设置里首次存了上限的时刻（ISO）；之前的回收不算 */
  启用于: string | null;
  /** 每次改次数从哪刻起生效（按存的先后）；判暂停按收回那一刻的上限。老数据没记 = 从启用那刻起就是现在这两格 */
  历次: { 从: string; 超时: number | null; 沉睡: number | null }[];
};
export type 回收事件 = { userId: string; 种: 回收种; 对象: string; at: string };

export const 回收上限key = "enterprise.recycle_cap";
export const 回收事件key = "enterprise.recycle_cap.events";
export const 回收解除key = "enterprise.recycle_cap.released";
const 事件保留天 = 800; // 满了不自动恢复，暂停由事件现算，事件不能太早删
const 日 = 24 * 3600 * 1000;

export const 默认回收上限: 回收上限设置 = { 超时: null, 沉睡: null, 能自领公海: false, 启用于: null, 历次: [] };

const 认次数 = (v: unknown): number | null => (typeof v === "number" && Number.isInteger(v) && v >= 1 && v <= 999 ? v : null);

export function 认回收上限(v: unknown): 回收上限设置 {
  const o = v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  const 启用于 = typeof o.启用于 === "string" && !Number.isNaN(Date.parse(o.启用于)) ? o.启用于 : null;
  const 超时 = 认次数(o.超时), 沉睡 = 认次数(o.沉睡);
  const 存的 = (Array.isArray(o.历次) ? o.历次 as unknown[] : []).flatMap((x) => {
    const h = x && typeof x === "object" ? (x as Record<string, unknown>) : {};
    return typeof h.从 === "string" && !Number.isNaN(Date.parse(h.从)) ? [{ 从: h.从, 超时: 认次数(h.超时), 沉睡: 认次数(h.沉睡) }] : [];
  });
  const 历次 = 存的.length ? 存的 : 启用于 ? [{ 从: 启用于, 超时, 沉睡 }] : [];
  return { 超时, 沉睡, 能自领公海: o.能自领公海 === true, 启用于, 历次 };
}

export async function 读回收上限(): Promise<回收上限设置> {
  return 认回收上限(await getSetting<unknown>(回收上限key));
}

/** 存设置（系统管理员；调用方查权限）。首次存了任一格次数时记启用时刻，之后不动；改了次数在 历次 里追加一段，只管以后的收回：不会当场停人，也不会放人 */
export async function 存回收上限(新: Pick<回收上限设置, "超时" | "沉睡" | "能自领公海">, 现在: Date = new Date()): Promise<回收上限设置> {
  const 超时 = 认次数(新.超时), 沉睡 = 认次数(新.沉睡);
  // 读旧值和写在同一个事务里：两人同时存，历次 两段都留得住
  const 出 = await 查完再写(async (tx): Promise<回收上限设置> => {
    const 行 = await tx.setting.findUnique({ where: { key: 回收上限key } });
    let 存着: unknown = null;
    try { 存着 = 行 ? JSON.parse(行.value) : null; } catch { /* 坏了当没设 */ }
    const 旧 = 认回收上限(存着);
    const 启用于 = 旧.启用于 ?? (超时 !== null || 沉睡 !== null ? 现在.toISOString() : null);
    const 改了次数 = 超时 !== 旧.超时 || 沉睡 !== 旧.沉睡;
    const 要存: 回收上限设置 = {
      超时, 沉睡,
      能自领公海: 新.能自领公海 === true,
      启用于,
      历次: 启用于 && 改了次数 ? [...旧.历次, { 从: 现在.toISOString(), 超时, 沉睡 }] : 旧.历次,
    };
    const value = JSON.stringify(要存);
    await tx.setting.upsert({ where: { key: 回收上限key }, update: { value }, create: { key: 回收上限key, value } });
    return 要存;
  });
  invalidateSettingsCache();
  return 出;
}

/** 事件 / 解除的解析（纯函数；停表在事务里用 tx 读原始值后也走这两个） */
export function 认回收事件(v: unknown): 回收事件[] {
  if (!Array.isArray(v)) return [];
  return v.filter((e): e is 回收事件 => !!e && typeof e === "object" && typeof (e as 回收事件).userId === "string" && ((e as 回收事件).种 === "超时" || (e as 回收事件).种 === "沉睡") && typeof (e as 回收事件).对象 === "string" && typeof (e as 回收事件).at === "string");
}
export function 认回收解除(v: unknown): Record<string, string> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string>) : {};
}

async function 读事件(): Promise<回收事件[]> { return 认回收事件(await getSetting<unknown>(回收事件key)); }
async function 读解除(): Promise<Record<string, string>> { return 认回收解除(await getSetting<unknown>(回收解除key)); }

/** 247：回收暂停变了（记满 / 撤回 / 解除；改上限不动任何人的暂停，不用调）就给停表追加一份「管理员暂停」版本；失败只打日志，不挡本来的动作 */
async function 同步停表暂停(userIds: readonly string[], 现在: Date): Promise<void> {
  try { await (await import("./stop-clock-settings")).同步管理员暂停(userIds, 现在); }
  catch (e) { console.warn("[停表暂停] 没追加版本：", e instanceof Error ? e.message : e); }
}

/** 北京自然月：当月 1 日 0 点 */
export function 月起点(现在: Date): Date {
  const 墙 = beijingWallClock(现在);
  return new Date(Date.UTC(墙.getUTCFullYear(), 墙.getUTCMonth(), 1) - 8 * 3600 * 1000);
}
const 月键 = (t: number) => { const 墙 = beijingWallClock(new Date(t)); return 墙.getUTCFullYear() * 12 + 墙.getUTCMonth(); };

export type 回收次数 = { 超时: number; 沉睡: number };
/** 计次起点：启用时刻、该人最近一次解除时刻，取晚的 */
const 起点of = (设: 回收上限设置, 解除表: Record<string, string>, userId: string): number =>
  Math.max(设.启用于 ? Date.parse(设.启用于) : Infinity, 解除表[userId] ? Date.parse(解除表[userId]) : 0);

/** 本月（自然月，且在启用 / 解除之后）数到几次，界面和通知文案用 */
export function 算次数(设: 回收上限设置, 事件们: readonly 回收事件[], 解除表: Record<string, string>, userId: string, 现在: Date): 回收次数 {
  const 出 = { 超时: 0, 沉睡: 0 };
  if (!设.启用于) return 出;
  const 起 = Math.max(起点of(设, 解除表, userId), 月起点(现在).getTime());
  for (const e of 事件们) {
    if (e.userId !== userId) continue;
    const t = Date.parse(e.at);
    if (t >= 起 && t <= 现在.getTime()) 出[e.种]++;
  }
  return 出;
}
/** 某一刻生效的上限（那一刻之前最后一次存的）；没有 = 不限 */
const 当时上限 = (设: 回收上限设置, 种: 回收种, t: number): number | null => 设.历次.filter((x) => Date.parse(x.从) <= t).at(-1)?.[种] ?? null;

/**
 * 暂停判定：启用 / 解除之后，某一次收回发生时，这一种在那个自然月数到的次数达到了「当时生效的」上限，就暂停；只有解除能恢复。
 * 按当时的上限判，不拿现在的上限套旧事件：调低不当场停人（下一次被收回时才按新上限判），调高、改成不限也不放人（E-928 须直属上级确认）。
 * 每月各数各的、每月归零；解除后从解除那刻起当月重数
 */
export function 已暂停(设: 回收上限设置, 事件们: readonly 回收事件[], 解除表: Record<string, string>, userId: string, 现在: Date): boolean {
  return 暂停起于(设, 事件们, 解除表, userId, 现在) !== null;
}
/** 触发暂停的那一次收回的时刻（毫秒）；没暂停 = null */
function 暂停起于(设: 回收上限设置, 事件们: readonly 回收事件[], 解除表: Record<string, string>, userId: string, 现在: Date): number | null {
  if (!设.启用于) return null;
  const 起 = 起点of(设, 解除表, userId);
  const 数着 = new Map<string, number>();
  const 有效 = 事件们.filter((e) => e.userId === userId).map((e) => ({ 种: e.种, t: Date.parse(e.at) }))
    .filter((e) => e.t >= 起 && e.t <= 现在.getTime()).sort((a, b) => a.t - b.t);
  for (const { 种, t } of 有效) {
    const k = `${月键(t)}:${种}`;
    const n = (数着.get(k) ?? 0) + 1;
    数着.set(k, n);
    const 限 = 当时上限(设, 种, t);
    if (限 !== null && n >= 限) return t;
  }
  return null;
}

/** 现在谁因为回收次数已满在暂停接收（值 = 本月已被收回次数，可能是 0：上月满了一直停着） */
export async function 回收暂停们(现在: Date = new Date()): Promise<Map<string, 回收次数>> {
  const 出 = new Map<string, 回收次数>();
  const 设 = await 读回收上限();
  if (!设.启用于) return 出;
  const [事件们, 解除表] = await Promise.all([读事件(), 读解除()]);
  for (const id of new Set(事件们.map((e) => e.userId))) {
    if (已暂停(设, 事件们, 解除表, id, 现在)) 出.set(id, 算次数(设, 事件们, 解除表, id, 现在));
  }
  return 出;
}
export async function 回收暂停了(userId: string, 现在: Date = new Date()): Promise<boolean> {
  return (await 回收暂停们(现在)).has(userId);
}

export const 暂停接收话 = (名?: string | null) => `${名 ? `「${名}」` : "他"}回收次数已满，暂停接收`;
export const 参与状态暂停话 = "暂停（回收次数已满）";

/**
 * 能不能接收（分配 / 转让 / 交接）：null = 能；否则是提示话。
 * 先看管理员暂停（回收次数已满，E-926），再看本人开关（E-1141 / T-0222，receive-self.ts）：管理员暂停优先，本人开着也解不开暂停。
 * 方式（接收方式）：被动（默认，他人分配 / 自动分配 / 他人转让）两个原因都拦；主动（本人自领、确认交接、转给自己）和管理员交接（离职 / 停用）只拦「接收 = 关」，休息日不拦。
 * 名字没改（回收暂停问题）：下面十来处调用方都是「接收」这一道闸，本人开关并进这里 = 一处改全覆盖
 */
export async function 回收暂停问题(userId: string, 现在?: Date, 方式: 接收方式 = "被动", 不看手拨 = false): Promise<string | null> {
  if (await 回收暂停了(userId, 现在 ?? new Date())) {
    const u = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }).catch(() => null);
    return 暂停接收话(u?.name);
  }
  // 1215A-06b：系统管理员或市场管理手拨的「暂停」也拦（管全部接收的状态，禁止不拦）（所有接收方式；规则「线索分配」关着不看）。指定问题自己有一句更具体的话，传 不看手拨
  if (!不看手拨) {
    const { 手动暂停接收问题 } = await import("./receive-pause"); // 动态引：receive-pause 又引本文件，顶层互引会成环
    const 手拨 = await 手动暂停接收问题(userId);
    if (手拨) return 手拨;
  }
  return 本人不接收问题(userId, 现在, 方式);
}

/**
 * 本人自己去公海领（客户、项目）：管理员暂停（设置里没放开「暂停期间能自领」时）先拦；本人关了接收 / 休息日没开接收，不看那个放开项，一律拦
 * （放开项只管管理员暂停那一半，本人自己关的是本人的意思）
 */
export async function 公海自领问题(userId: string, 现在?: Date): Promise<string | null> {
  const 设 = await 读回收上限();
  if (!设.能自领公海 && (await 回收暂停了(userId, 现在 ?? new Date()))) return "你的回收次数已满，暂停接收，需直属上级确认恢复后才能自己去公海领取";
  // 1215A-06b（E-1139 第 01 条）：手拨的「暂停」，本人自领也拦（和首页开关一样宽）；放开项只管回收满那一半
  const { 手动暂停们 } = await import("./receive-pause");
  const 态 = (await 手动暂停们())[userId];
  if (态) return `你现在是「${态}」，暂不接收新的客户 / 项目，不能自己去公海领取；请找${态 === "暂停" ? "系统管理员或市场管理" : "系统管理员"}在「设置 → 组织架构 → 线索分配」改回「允许」`;
  return 本人自领问题(userId, 现在);
}

/** 解除（调用方先用 能解除回收暂停 查权限）：此刻之前的次数不再算，从此刻起当月重新数 */
export async function 解除回收暂停(userId: string, 现在: Date = new Date()): Promise<void> {
  await 查完再写(async (tx) => {
    const 行 = await tx.setting.findUnique({ where: { key: 回收解除key } });
    let 原: Record<string, string> = {};
    try { const v: unknown = 行 ? JSON.parse(行.value) : {}; if (v && typeof v === "object" && !Array.isArray(v)) 原 = v as Record<string, string>; } catch { /* 坏了当空 */ }
    const value = JSON.stringify({ ...原, [userId]: 现在.toISOString() });
    await tx.setting.upsert({ where: { key: 回收解除key }, update: { value }, create: { key: 回收解除key, value } });
  });
  invalidateSettingsCache();
  await 同步停表暂停([userId], 现在);
}

/** 谁能确认恢复：直属上级；没有直属上级（没填 / 已停用 / 离职）才轮到系统管理员；市场管理和其他人都不能 */
export function 能解除回收暂停(org: 组织, meId: string, userId: string): boolean {
  const 上 = 直属上级of(org, userId);
  return 上 ? 上 === meId : 是系统管理员of(org, meId);
}
/** 这个人被暂停时该由谁确认恢复：直属上级 id；null = 系统管理员兜底 */
export const 确认恢复人of = (org: 组织, userId: string): string | null => 直属上级of(org, userId);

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
    await 同步停表暂停([userId], 现在);
    await 通知本次(userId, 种, 对象, 现在);
  } catch (e) {
    console.warn("[回收次数] 没记上：", e instanceof Error ? e.message : e);
  }
}

/** 收回被撤销：这一次扣回（按对象 key 前缀删，key 形如 overdue:项目id:时刻）。目前没有入口调用（见文件头，tests/ent-recycle-cap-undo.test.ts 钉着）；它会当场解开暂停、不在撤销的事务里，真要接入得先改这两处 */
export async function 撤回收(对象前缀: string, 现在: Date = new Date()): Promise<void> {
  try {
    const 扣的: string[] = [];
    await 查完再写(async (tx) => {
      const 行 = await tx.setting.findUnique({ where: { key: 回收事件key } });
      if (!行) return;
      let 原: 回收事件[] = [];
      try { const v: unknown = JSON.parse(行.value); if (Array.isArray(v)) 原 = v as 回收事件[]; } catch { return; }
      const 新们 = 原.filter((e) => !e.对象.startsWith(对象前缀));
      if (新们.length === 原.length) return;
      扣的.push(...原.filter((e) => e.对象.startsWith(对象前缀)).map((e) => e.userId));
      await tx.setting.update({ where: { key: 回收事件key }, data: { value: JSON.stringify(新们) } });
    });
    invalidateSettingsCache();
    if (扣的.length) await 同步停表暂停(扣的, 现在);
  } catch (e) {
    console.warn("[回收次数] 没扣回：", e instanceof Error ? e.message : e);
  }
}

/** 「确认恢复」链接：系统管理员落到「组织架构」，其他人（直属上级）落到「线索配额」栏，都带 ?highlight= 高亮那一行 */
export const 恢复链接 = (userId: string, 收件人是系统管理员: boolean) => `/settings?tab=${收件人是系统管理员 ? "org" : "quota"}&highlight=${encodeURIComponent(userId)}`;

async function 通知本次(userId: string, 种: 回收种, 对象: string, 现在: Date): Promise<void> {
  const 设 = await 读回收上限();
  if (!设.启用于) return;
  const [事件们, 解除表] = await Promise.all([读事件(), 读解除()]);
  // 按写进去的先后判：只看排在自己前面的 = 之前，取到自己为止 = 之后。几次收回几乎同时，各看各的一段，恰好一次是「从没停变成停」
  const 本人的 = 事件们.filter((e) => e.userId === userId);
  const 位 = 本人的.findIndex((e) => e.种 === 种 && e.对象 === 对象);
  if (位 < 0) return; // 刚记完就被撤回
  const 到自己 = 本人的.slice(0, 位 + 1);
  // 排在前面的时刻可能比自己晚，截到其中最晚的一刻，不漏数
  const 截至 = new Date(Math.max(现在.getTime(), ...到自己.map((e) => Date.parse(e.at)).filter((t) => !Number.isNaN(t))));
  // 这一次之前就已经是暂停状态（上月满了一直停着）的，不再发「差一次」「已满」
  if (已暂停(设, 到自己.slice(0, -1), 解除表, userId, 截至)) return;
  // 去重键用本人这一轮的实际起点（启用时刻、北京月初、解除时刻取最晚）+ 种类；这一次让他从没停变成停才发（调低上限后次数可能已超过上限），满后再被收不重发
  const 轮 = `${Math.max(起点of(设, 解除表, userId), 月起点(现在).getTime())}:${种}`;
  if (!已暂停(设, 到自己, 解除表, userId, 截至)) {
    // 上限取收回那一刻的，和 已暂停 同一个口径；差一次的键带上限值：改了上限，再到差一次时重新提醒
    const 上限 = 当时上限(设, 种, 现在.getTime());
    if (上限 !== null && 算次数(设, 到自己, 解除表, userId, 截至)[种] === 上限 - 1) {
      await notify([userId], { kind: "回收次数", title: "再被系统收回 1 次，你的回收次数就满了，满了会暂停接收新的分配和转让", link: "/", key: `recap-near:${userId}:${轮}:${上限}` });
    }
    return;
  }
  const { 读组织 } = await import("@/lib/biz-core/org");
  const { 系统管理员们 } = await import("@/lib/biz-core/tri-state-people");
  const org = await 读组织();
  const 名 = (await prisma.user.findUnique({ where: { id: userId }, select: { name: true } }))?.name ?? "同事";
  const 上 = 确认恢复人of(org, userId);
  const key = `recap-full:${userId}:${轮}`;
  // 本人：只告知；直属上级（没有就系统管理员）：带「确认恢复」链接，不会自动恢复
  await notify([userId], { kind: "回收次数", title: "你被系统收回的次数已满，暂停接收新的分配和转让", body: `需${上 ? "直属上级" : "系统管理员"}确认后才能恢复`, link: "/", key });
  const 确认的人 = 上 ? [上] : 系统管理员们(org).filter((id) => id !== userId);
  for (const id of 确认的人) {
    await notify([id], { kind: "回收次数", title: `${名}被系统收回的次数已满，暂停接收新的分配和转让`, body: "不会自动恢复，请确认恢复", link: 恢复链接(userId, 是系统管理员of(org, id)), key: `${key}:confirm` });
  }
  if (上) await notify(系统管理员们(org).filter((id) => id !== 上 && id !== userId), { kind: "回收次数", title: `${名}被系统收回的次数已满，已暂停接收（由其直属上级确认恢复）`, link: "/", key: `${key}:fyi` });
}

/** 月：暂停是之前某个月触发的才给（北京月份 1-12），次数数的是那个月的 */
export type 回收暂停提示 = { 次数: number; 由: "直属上级" | "系统管理员"; 月?: number };
/** 首页顶部提示（只给被暂停本人）；没暂停 = null */
export async function 我的回收暂停(userId: string, 现在: Date = new Date()): Promise<回收暂停提示 | null> {
  const [设, 事件们, 解除表] = await Promise.all([读回收上限(), 读事件(), 读解除()]);
  const 起于 = 暂停起于(设, 事件们, 解除表, userId, 现在);
  if (起于 === null) return null;
  const 上月的 = 月键(起于) !== 月键(现在.getTime());
  // 之前月份触发的：数到那个月月末为止（下月月初前 1 毫秒）
  const 数到 = 上月的 ? new Date(月起点(new Date(月起点(new Date(起于)).getTime() + 32 * 日)).getTime() - 1) : 现在;
  const 停 = 算次数(设, 事件们, 解除表, userId, 数到);
  const org = await (await import("@/lib/biz-core/org")).读组织();
  return { 次数: 停.超时 + 停.沉睡, 由: 确认恢复人of(org, userId) ? "直属上级" : "系统管理员", ...(上月的 ? { 月: beijingWallClock(new Date(起于)).getUTCMonth() + 1 } : {}) };
}
