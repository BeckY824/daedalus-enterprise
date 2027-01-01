/**
 * 读冷却设置（T-1054）。单独一个文件：公海回避、项目回避这些底层判定也要读天数，从 return-cooldown-db.ts 引会绕成环。
 */
import type { Prisma } from "@/generated/prisma";
import { getSetting } from "@/lib/settings";
import { prisma } from "@/lib/prisma";
import { 冷却设置键, 解析冷却设置, type 冷却设置 } from "@/lib/biz-core/return-cooldown";

/**
 * 读设置。事务里要读就传 db = tx：走事务自己的连接直接查那一行，不走 getSetting（缓存失效时它走全局 prisma，
 * 事务占着唯一连接会等到超时）。事务外不传，走缓存
 */
export async function 读冷却设置(db?: Pick<Prisma.TransactionClient, "setting">): Promise<冷却设置> {
  if (!db) return 解析冷却设置(await getSetting<unknown>(冷却设置键));
  const 行 = await db.setting.findUnique({ where: { key: 冷却设置键 }, select: { value: true } });
  let 值: unknown = null;
  try { 值 = 行 ? JSON.parse(行.value) : null; } catch { 值 = null; }
  return 解析冷却设置(值);
}

/** 只要冷却天数（null = 永久）。db 可以照手上的传：是全局 prisma 就走缓存（列表、客户页有查询句数上限），是事务才直查 */
export async function 读冷却天数(db?: object): Promise<number | null> {
  const 事务 = db && db !== prisma ? (db as Pick<Prisma.TransactionClient, "setting">) : undefined;
  return (await 读冷却设置(事务)).冷却天数;
}

/** project/list.ts：仅创建人ids 出的名单当时用的冷却天数；仅创建人条件 是同步的，从这里取 */
export const 名单天数 = new WeakMap<ReadonlySet<string>, number | null>();
