/**
 * T-1214 提交号：表单每次打开生成一个号，同一人同一号再来认回上次的结果（回包丢了再点不重建、不重记）。
 * 不改库结构：记在 UserPref（主键 userId + key，天然挡并发的第二份），键带前缀，读账号偏好时滤掉。
 * 不放 "use server" 文件：这里收 userId。
 */
import { createHash } from "node:crypto";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";

export const 提交号前缀 = "submit:";
export const 刚才已建好话 = "刚才那次已建好，这次改的没存";
const 还在办话 = "刚才那次还在处理，稍等几秒再点";

export type 记下的 = { 摘要: string; customerId?: string; projectId?: string; followUpId?: string | null; 回执?: unknown; 办中?: true };
export type 改过了 = { ok: false; error: string; 已建好?: { projectId: string; customerId?: string } };
export type 记号 = { userId: string; key: string; 摘要: string };

const 排好 = (v: unknown): unknown => Array.isArray(v) ? v.map(排好)
  : v && typeof v === "object" && !(v instanceof Date) ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, 排好(x)]))
  : v;

/** 号的样子不对 = 当没带 */
export function 认记号(userId: string, 号: unknown, 内容: unknown): 记号 | null {
  if (typeof 号 !== "string" || !/^[\w-]{8,64}$/.test(号)) return null;
  return { userId, key: 提交号前缀 + 号, 摘要: createHash("sha256").update(JSON.stringify(排好(内容))).digest("hex") };
}

const 哪行 = (m: 记号) => ({ userId_key: { userId: m.userId, key: m.key } });

export async function 读记下的(m: 记号): Promise<记下的 | null> {
  const 行 = await prisma.userPref.findUnique({ where: 哪行(m), select: { value: true } });
  return 行 ? (JSON.parse(行.value) as 记下的) : null;
}

/** 和业务写入同一个事务里记：撞主键（同一号并发的第二份）整笔回滚 */
export async function 事务里记(tx: Prisma.TransactionClient, m: 记号, 记: Omit<记下的, "摘要">): Promise<void> {
  await tx.userPref.create({ data: { userId: m.userId, key: m.key, value: JSON.stringify({ 摘要: m.摘要, ...记 }) } });
}

/** 事务提交以后才知道的回执几格（转走了没有），补记给认回用；记不上不影响这次的结果 */
export async function 记回执(m: 记号, 回执: unknown): Promise<void> {
  try {
    const 上 = await 读记下的(m);
    if (上) await prisma.userPref.update({ where: 哪行(m), data: { value: JSON.stringify({ ...上, 回执 } satisfies 记下的) } });
  } catch { /* 认回时少这几格 */ }
}

/** 内容和上次不一样：不当成功，给项目 */
export function 不一样(m: 记号, 上: 记下的): 改过了 | null {
  if (上.办中) return { ok: false, error: 还在办话 };
  if (上.摘要 === m.摘要) return null;
  return { ok: false, error: 刚才已建好话, ...(上.projectId ? { 已建好: { projectId: 上.projectId, ...(上.customerId ? { customerId: 上.customerId } : {}) } } : {}) };
}

/** 建项目那两条（记录和业务同一个事务）：办之前认一次；没办成再认一次（同一号并发，后到的那份回滚了） */
export async function 只办一次<T extends { ok: boolean }>(m: 记号 | null, 认回: (上: 记下的) => Promise<T>, 做: () => Promise<T>): Promise<T | 改过了> {
  if (!m) return 做();
  const 认 = async () => { const 上 = await 读记下的(m); return 上 ? 不一样(m, 上) ?? (await 认回(上)) : null; };
  const 先 = await 认();
  if (先) return 先;
  const r = await 做();
  return r.ok ? r : (await 认()) ?? r;
}

/** 写在别处、进不了同一个事务的（只记到现有项目）：先占号，办成记回执，没办成放掉 */
export async function 占号办<T extends { ok: boolean }>(m: 记号, projectId: string, 做: () => Promise<T>): Promise<T | 改过了 | (T & { 已认回: true })> {
  try {
    await prisma.userPref.create({ data: { userId: m.userId, key: m.key, value: JSON.stringify({ 摘要: m.摘要, 办中: true }) } });
  } catch (e) {
    const 上 = await 读记下的(m);
    if (!上) throw e;
    return 不一样(m, 上) ?? { ...(上.回执 as T), 已认回: true as const };
  }
  let 成 = false;
  try {
    const r = await 做();
    if (r.ok) {
      成 = true;
      await prisma.userPref.update({ where: 哪行(m), data: { value: JSON.stringify({ 摘要: m.摘要, projectId, 回执: r } satisfies 记下的) } });
    }
    return r;
  } finally {
    if (!成) await prisma.userPref.deleteMany({ where: { userId: m.userId, key: m.key } });
  }
}
