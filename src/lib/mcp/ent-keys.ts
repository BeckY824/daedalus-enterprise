import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/auth";
import { 读组织 } from "@/lib/enterprise/org";
import { 是岗位账号 } from "@/lib/enterprise/finance-people";

/**
 * 企业版的外部 AI 工具接入（T-1029）：每人一把自己的钥匙。团队版 / 个人版仍走 token.ts 那把共用的。
 *   - 总开关和「谁可以接」存 Setting（只由总管理改，权限在调用方判），默认关、默认谁都不能接；
 *   - 钥匙只存摘要，按人一行存 UserPref（只读的销售教练也写得了自己那行）；明文只在 生成钥匙 的返回值里出现一次。
 * 直接读库、不走设置缓存：撤销、取消勾选要下一次请求就生效。
 */
const 开通键 = "mcpAccess";
export const 钥匙键 = "mcpKey";

export type 开通 = { on: boolean; users: string[] };
/** hash 空 = 被总管理撤了（留一行给本人看「已被撤销」；空摘要认不上任何钥匙） */
type 钥匙 = { hash: string; createdAt: string; lastUsedAt: string | null; revoked?: boolean };

const 摘要 = (t: string) => createHash("sha256").update(t).digest("hex");
function 解<T>(s: string | undefined): T | null {
  try {
    return s ? (JSON.parse(s) as T) : null;
  } catch {
    return null;
  }
}

const 人前缀 = `${开通键}:`;
export async function 读开通(): Promise<开通> {
  const rows = await prisma.setting.findMany({ where: { OR: [{ key: 开通键 }, { key: { startsWith: 人前缀 } }] } });
  return {
    on: 解<{ on?: boolean }>(rows.find((r) => r.key === 开通键)?.value)?.on === true,
    users: rows.flatMap((r) => (r.key.startsWith(人前缀) ? [r.key.slice(人前缀.length)] : [])),
  };
}

/* 总开关一行、每个勾上的人一行，各写各的：两位总管理同时改不会拿旧值盖掉对方的 */
export async function 设总开关(on: boolean): Promise<void> {
  const value = JSON.stringify({ on });
  await prisma.setting.upsert({ where: { key: 开通键 }, create: { key: 开通键, value }, update: { value } });
}
export async function 设可接(userId: string, 可: boolean): Promise<void> {
  const key = 人前缀 + userId;
  if (可) await prisma.setting.upsert({ where: { key }, create: { key, value: "1" }, update: { value: "1" } });
  else await prisma.setting.deleteMany({ where: { key } });
}

/** 只读管理员、销售兼管理员都不给接 */
export const 管理员不开放话 = "带管理员身份的账号不开放外部 AI 工具接入：管理员能看的范围比本人业务大，钥匙放在外部工具里风险高。要用请换不带管理员身份的销售账号（由总管理开通）";

/** 按身份就开不了的（停用、岗位账号、只读管理员）：能勾 = null */
export async function 身份不让接的原因(userId: string): Promise<string | null> {
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { active: true } });
  if (!u?.active) return "这个账号已停用，钥匙不能用了";
  if (await 是岗位账号(userId)) return "这个账号不开放外部 AI 工具接入";
  const 角色们 = (await 读组织()).成员.get(userId)?.角色们 ?? [];
  if (角色们.includes("admin") && !角色们.includes("director")) return 管理员不开放话;
  return null;
}

/** 这个人现在能不能接：能 = null，不能 = 给人看的那句话 */
export async function 不能接的原因(userId: string): Promise<string | null> {
  const 身份 = await 身份不让接的原因(userId);
  if (身份) return 身份;
  const v = await 读开通();
  if (!v.on) return "总管理关掉了外部 AI 工具接入";
  if (!v.users.includes(userId)) return "总管理没有给你开通外部 AI 工具接入（或已取消），要用请找总管理";
  return null;
}

/** 生成（旧的同时作废）。能不能接由调用方先用 不能接的原因 判 */
export async function 生成钥匙(userId: string, now = new Date()): Promise<string> {
  const token = `dcrm_${randomBytes(24).toString("base64url")}`;
  const value = JSON.stringify({ hash: 摘要(token), createdAt: now.toISOString(), lastUsedAt: null } satisfies 钥匙);
  await prisma.userPref.upsert({ where: { userId_key: { userId, key: 钥匙键 } }, create: { userId, key: 钥匙键, value }, update: { value } });
  return token;
}

export async function 撤钥匙(userId: string): Promise<boolean> {
  return (await prisma.userPref.deleteMany({ where: { userId, key: 钥匙键 } })).count > 0;
}

/** 总管理撤别人的：摘要清掉、记一笔「被撤」。本来就没有可撤的回 false */
export async function 撤别人钥匙(userId: string): Promise<boolean> {
  const 行 = await prisma.userPref.findUnique({ where: { userId_key: { userId, key: 钥匙键 } } });
  const v = 解<钥匙>(行?.value);
  if (!v?.hash) return false;
  await prisma.userPref.update({ where: { userId_key: { userId, key: 钥匙键 } }, data: { value: JSON.stringify({ ...v, hash: "", revoked: true }) } });
  return true;
}

export type 我的钥匙 = { createdAt: string; lastUsedAt: string | null } | "被撤" | null;
export async function 读我的钥匙(userId: string): Promise<我的钥匙> {
  const v = 解<钥匙>((await prisma.userPref.findUnique({ where: { userId_key: { userId, key: 钥匙键 } } }))?.value);
  if (!v) return null;
  return v.hash ? { createdAt: v.createdAt, lastUsedAt: v.lastUsedAt } : "被撤";
}

/** 谁有钥匙、什么时候生成和最近用过；不带摘要 */
export async function 钥匙们(): Promise<{ userId: string; createdAt: string; lastUsedAt: string | null }[]> {
  const rows = await prisma.userPref.findMany({ where: { key: 钥匙键 } });
  return rows.flatMap((r) => {
    const v = 解<钥匙>(r.value);
    return v?.hash ? [{ userId: r.userId, createdAt: v.createdAt, lastUsedAt: v.lastUsedAt }] : [];
  });
}

export type 认到 = { ok: true; who: SessionUser } | { ok: false; 原因: string | null };

/** 拿钥匙换「这是谁」。原因 = null：不是任何人的钥匙（错的、撤了的、旧的） */
export async function 认钥匙(给的: string | null | undefined, now = new Date()): Promise<认到> {
  if (!给的) return { ok: false, 原因: null };
  const 要 = Buffer.from(摘要(给的));
  const 行 = (await prisma.userPref.findMany({ where: { key: 钥匙键 } })).find((r) => {
    const h = Buffer.from(解<钥匙>(r.value)?.hash ?? "");
    return h.length === 要.length && timingSafeEqual(h, 要);
  });
  if (!行) return { ok: false, 原因: null };
  const 原因 = await 不能接的原因(行.userId);
  if (原因) return { ok: false, 原因 };
  const u = await prisma.user.findUnique({ where: { id: 行.userId }, select: { id: true, name: true, email: true, role: true, title: true, avatar: true, guideSeen: true } });
  if (!u) return { ok: false, 原因: null };
  // 带着旧值改：中间被撤掉 / 重新生成了就改不到，不会把旧钥匙写回去
  await prisma.userPref.updateMany({
    where: { userId: 行.userId, key: 钥匙键, value: 行.value },
    data: { value: JSON.stringify({ ...解<钥匙>(行.value)!, lastUsedAt: now.toISOString() }) },
  });
  return { ok: true, who: u };
}

/* 每人每分钟次数上限：滑动窗口放内存，同 lib/ai-quota.ts（每个进程各记各的） */
export const 每分钟上限 = 30;
const 记录 = new Map<string, number[]>();
/** 放行 = null；超了回还要等几秒（这次不计数） */
export function 占一次(userId: string, now = Date.now()): number | null {
  const 近 = (记录.get(userId) ?? []).filter((t) => t > now - 60_000);
  记录.set(userId, 近);
  if (近.length >= 每分钟上限) return Math.max(1, Math.ceil((近[0] + 60_000 - now) / 1000));
  近.push(now);
  return null;
}

const 超限记过 = new Map<string, number>();
/** 超限的拒绝同一分钟只记一次日志（外部工具死循环不刷屏）：该记回 true */
export function 超限要记(userId: string, now = Date.now()): boolean {
  if ((超限记过.get(userId) ?? -Infinity) > now - 60_000) return false;
  超限记过.set(userId, now);
  return true;
}

/** 停用账号时删钥匙；删掉的是还能用的钥匙回 true（停用日志里带一句） */
export async function 停用删钥匙(tx: Pick<typeof prisma, "userPref">, userId: string): Promise<boolean> {
  const 行 = await tx.userPref.findUnique({ where: { userId_key: { userId, key: 钥匙键 } } });
  await tx.userPref.deleteMany({ where: { userId, key: 钥匙键 } });
  return !!解<钥匙>(行?.value)?.hash;
}
export const 停用带钥匙话 = "；连同外部 AI 工具的钥匙一起作废";

/** 结果里有多少条：数组数长度；对象把里面的数组加起来；单条记录算 1 */
export function 条数(data: unknown): number {
  if (Array.isArray(data)) return data.length;
  if (!data || typeof data !== "object") return 0;
  const 列 = Object.values(data).filter(Array.isArray);
  if (列.length) return 列.reduce((n, a) => n + a.length, 0);
  return "id" in data ? 1 : 0;
}
