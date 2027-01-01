/**
 * 包发站内通知、留操作记录的写口（解耦，T-1808）：包不直接碰 entNotice、auditLog。
 * 拒一种：这个包没装。
 * db 传调用处手上那个（事务里传 tx），可见范围、事务、切换视图只读都和直接调一样；这里不另开事务。
 * 都不写成 async：原样返回数据库的那个 promise。
 */
import type { Prisma, PrismaClient } from "@/generated/prisma";
import { 包没装 } from "@/lib/packs-off";
import type { 包名 } from "@/lib/pack-slots";
import type { 只读库 } from "@/lib/pack-db";

type 通知库 = { entNotice: PrismaClient["entNotice"] };
type 记录库 = { auditLog: PrismaClient["auditLog"] };

function 准写(包: 包名): void {
  if (包没装(包)) throw new Error(`${包}包没装，不能写通知和操作记录`);
}

/** 同一人同一个键只有一条：没有才建，已有的原样不动（未读已读不变）。回库里那一条 */
export function 发通知(包: 包名, db: 通知库, 行: Prisma.EntNoticeUncheckedCreateInput & { dedupeKey: string }) {
  准写(包);
  return db.entNotice.upsert({
    where: { userId_dedupeKey: { userId: 行.userId, dedupeKey: 行.dedupeKey } }, update: {}, create: 行,
    select: { id: true, createdAt: true, title: true, body: true, readAt: true },
  });
}

/** 符合条件里还没读的标已读 */
export function 收起通知(包: 包名, db: 通知库, where: Prisma.EntNoticeWhereInput, 现在: Date) {
  准写(包);
  return db.entNotice.updateMany({ where: { ...where, readAt: null }, data: { readAt: 现在 } });
}

export function 改一条通知(包: 包名, db: 通知库, id: string, data: Prisma.EntNoticeUpdateInput) {
  准写(包);
  return db.entNotice.update({ where: { id }, data });
}

/** 不分读没读，符合条件的都改 */
export function 改通知们(包: 包名, db: 通知库, where: Prisma.EntNoticeWhereInput, data: Prisma.EntNoticeUpdateManyMutationInput) {
  准写(包);
  return db.entNotice.updateMany({ where, data });
}

export function 查通知<A extends Prisma.EntNoticeFindManyArgs>(包: 包名, db: 通知库, 查: Prisma.SelectSubset<A, Prisma.EntNoticeFindManyArgs>) {
  准写(包);
  return db.entNotice.findMany<A>(查);
}

export function 查一条通知<A extends Prisma.EntNoticeFindFirstArgs>(包: 包名, db: 通知库, 查: Prisma.SelectSubset<A, Prisma.EntNoticeFindFirstArgs>) {
  准写(包);
  return db.entNotice.findFirst<A>(查);
}

/** 有就改、没有就建：已有的那条也要换字的用这个，不换的用 发通知 */
export function 存通知<A extends Prisma.EntNoticeUpsertArgs>(包: 包名, db: 通知库, 参: Prisma.SelectSubset<A, Prisma.EntNoticeUpsertArgs>) {
  准写(包);
  return db.entNotice.upsert<A>(参);
}

export function 删通知们(包: 包名, db: 通知库, where: Prisma.EntNoticeWhereInput) {
  准写(包);
  return db.entNotice.deleteMany({ where });
}

export async function 有通知(包: 包名, db: 通知库, where: Prisma.EntNoticeWhereInput): Promise<boolean> {
  准写(包);
  return !!(await db.entNotice.findFirst({ where, select: { id: true } }));
}

export function 记操作(包: 包名, db: 记录库, data: Prisma.AuditLogUncheckedCreateInput) {
  准写(包);
  return db.auditLog.create({ data });
}

export function 查操作<A extends Prisma.AuditLogFindManyArgs>(包: 包名, db: 只读库<"auditLog">, 查: Prisma.SelectSubset<A, Prisma.AuditLogFindManyArgs>) {
  准写(包);
  return db.auditLog.findMany<A>(查);
}

export function 查一条操作<A extends Prisma.AuditLogFindFirstArgs>(包: 包名, db: 只读库<"auditLog">, 查: Prisma.SelectSubset<A, Prisma.AuditLogFindFirstArgs>) {
  准写(包);
  return db.auditLog.findFirst<A>(查);
}

export function 数操作(包: 包名, db: 只读库<"auditLog">, where: Prisma.AuditLogWhereInput) {
  准写(包);
  return db.auditLog.count({ where });
}
