/**
 * 包改项目的写口（解耦，T-1799）：包不直接碰 project 表，能写哪几格在这里一张表列清，多写一格 = 改这张表，审查看得见。
 * 拒两种：这个包没装；写了表外的格。条件、事务、可见范围都和直接调一样，这里不另开事务。
 */
import type { Prisma, PrismaClient } from "@/generated/prisma";
import { 包没装 } from "@/lib/packs-off";

const 能写的格 = {
  财务: [
    "contractAmount", "contractCurrency", "amount", "currency", "brokerFee", "acceptanceDate",
    "stockStatus", "logisticsStatus", "trackingNo",
    "invoiced", "invoicedAmount", "invoicedAt", "invoicedById", "invoiceAmountOverride",
    "settleStatus", "settleAmount", "settleCurrency", "settleSource", "settleAt", "settleById", "settleConfirmedAt", "settleConfirmedById",
    "commissionOfflinePendingAt", "commissionOfflineSettledAt", "commissionOfflineSettledById",
    "updatedAt", // 历史结算补写和撤回要保住原来的更新时刻
  ],
} as const satisfies Record<string, readonly (keyof Prisma.ProjectUncheckedUpdateManyInput)[]>;
type 能写的包 = keyof typeof 能写的格;
type 格们<包 extends 能写的包> = Pick<Prisma.ProjectUncheckedUpdateManyInput, (typeof 能写的格)[包][number]>;
type 项目库 = { project: PrismaClient["project"] };

function 准写(包: 能写的包, data: object): void {
  if (包没装(包)) throw new Error(`${包}包没装，不能改项目`);
  const 多 = Object.keys(data).filter((k) => !(能写的格[包] as readonly string[]).includes(k));
  if (多.length) throw new Error(`${包}包不能改项目的 ${多.join("、")}`);
}

/** 改一个项目，没有这个项目就抛错（和 project.update 一样）；只回 id */
export function 改项目<包 extends 能写的包>(包: 包, db: 项目库, id: string, data: 格们<包>) {
  准写(包, data);
  return db.project.update({ where: { id }, data, select: { id: true } });
}

/** 符合条件才改，回改了几个：先看再写的都走这个 */
export function 改项目们<包 extends 能写的包>(包: 包, db: 项目库, where: Prisma.ProjectWhereInput, data: 格们<包>) {
  准写(包, data);
  return db.project.updateMany({ where, data });
}
