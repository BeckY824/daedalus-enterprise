/**
 * 已结束项目按结束时的负责人算（E-1220：已结束的按结束时的负责人）。
 * 客户转人 / 离职交接会把名下已结束的项目一起转走（carry-over-db.ts 跟着客户转的项目、offboard-move.ts 转项目），
 * 教练范围若按现在的负责人认，甲结束的项目转给丙后，只带甲的教练就看不到了。这里读出这类项目：
 * 已结束（closedAt 有值）、closedAt 之后有转让留痕的，结束时的负责人 = closedAt 之后第一条转让留痕的原负责人（fromOwnerId），没写才用现在的。
 * 只读不写；教练范围开着且有人设了名单时才调（org.ts 读组织、visibility.ts 算原）。
 */
import type { PrismaClient } from "@/generated/prisma";

/** 结束后换手的两种留痕：转让、放回公海（pool-release，带原负责人；放回公海后再被领走的也按结束时的人认，A5） */

export async function 读已结项转手(db: Pick<PrismaClient, "project">): Promise<Map<string, { 现: string; 结束时: string }>> {
  const 行们 = await db.project.findMany({
    where: { closedAt: { not: null }, logs: { some: { kind: { in: ["transfer", "pool-release"] } } } },
    select: { id: true, ownerId: true, closedAt: true, logs: { where: { kind: { in: ["transfer", "pool-release"] } }, orderBy: { at: "asc" }, select: { at: true, fromOwnerId: true } } },
  });
  const 出 = new Map<string, { 现: string; 结束时: string }>();
  for (const p of 行们) {
    if (!p.closedAt) continue;
    const 之后 = p.logs.find((l) => l.at.getTime() >= p.closedAt!.getTime());
    const 结束时 = 之后?.fromOwnerId ?? p.ownerId;
    if (结束时 !== p.ownerId) 出.set(p.id, { 现: p.ownerId, 结束时 });
  }
  return 出;
}
