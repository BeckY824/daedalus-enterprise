/**
 * 包读写导入批次、导入行的口子（解耦，T-1808）：包不直接碰 entImportBatch、entImportRow。
 * 拒一种：这个包没装。
 * db 传调用处手上那个（事务里传 tx）；条件、返回的条数、可见范围都和直接调一样，这里不另开事务。
 * 都不写成 async：原样返回数据库的那个 promise。
 */
import type { Prisma, PrismaClient } from "@/generated/prisma";
import { 包没装 } from "@/lib/packs-off";
import type { 包名 } from "@/lib/pack-slots";

type 批库 = { entImportBatch: PrismaClient["entImportBatch"] };
type 行库 = { entImportRow: PrismaClient["entImportRow"] };

function 准用(包: 包名): void {
  if (包没装(包)) throw new Error(`${包}包没装，不能读写导入批次`);
}

export function 建批(包: 包名, db: 批库, data: Prisma.EntImportBatchUncheckedCreateInput) {
  准用(包);
  return db.entImportBatch.create({ data });
}

export function 改批(包: 包名, db: 批库, id: string, data: Prisma.EntImportBatchUpdateInput) {
  准用(包);
  return db.entImportBatch.update({ where: { id }, data });
}

/** 认领、让出、往前走都走这个：带条件改，回改了几个 */
export function 改批们(包: 包名, db: 批库, where: Prisma.EntImportBatchWhereInput, data: Prisma.EntImportBatchUpdateManyMutationInput) {
  准用(包);
  return db.entImportBatch.updateMany({ where, data });
}

export function 查批们<A extends Prisma.EntImportBatchFindManyArgs>(包: 包名, db: 批库, 查: Prisma.SelectSubset<A, Prisma.EntImportBatchFindManyArgs>) {
  准用(包);
  return db.entImportBatch.findMany<A>(查);
}

/** 没有回 null */
export function 查一批(包: 包名, db: 批库, id: string) {
  准用(包);
  return db.entImportBatch.findUnique({ where: { id } });
}

/** 没有就抛错 */
export function 取一批(包: 包名, db: 批库, id: string) {
  准用(包);
  return db.entImportBatch.findUniqueOrThrow({ where: { id } });
}

export function 数批(包: 包名, db: 批库, where: Prisma.EntImportBatchWhereInput) {
  准用(包);
  return db.entImportBatch.count({ where });
}

/** 按批归一下：哪几批里有对得上条件的导入行 */
export function 按批归导入行(包: 包名, db: 行库, where: Prisma.EntImportRowWhereInput) {
  准用(包);
  return db.entImportRow.groupBy({ by: ["batchId"], where });
}

export function 记导入行(包: 包名, db: 行库, data: Prisma.EntImportRowUncheckedCreateInput) {
  准用(包);
  return db.entImportRow.create({ data });
}

export function 改导入行们(包: 包名, db: 行库, where: Prisma.EntImportRowWhereInput, data: Prisma.EntImportRowUpdateManyMutationInput) {
  准用(包);
  return db.entImportRow.updateMany({ where, data });
}

export function 查导入行们<A extends Prisma.EntImportRowFindManyArgs>(包: 包名, db: 行库, 查: Prisma.SelectSubset<A, Prisma.EntImportRowFindManyArgs>) {
  准用(包);
  return db.entImportRow.findMany<A>(查);
}

export function 数导入行(包: 包名, db: 行库, where: Prisma.EntImportRowWhereInput) {
  准用(包);
  return db.entImportRow.count({ where });
}
