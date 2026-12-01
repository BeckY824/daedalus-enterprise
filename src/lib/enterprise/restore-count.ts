import type { Prisma } from "@prisma/client";

/**
 * 恢复出来的客户，分配也算分配（E-666 七，客户 12-01：「恢复也是分配，批量恢复的客户不能全砸给同一个人」）。
 * 公海分配本来不计本月已分（11-18 第 2 题）；但这位客户是「无效 → 恢复有效」之后出的公海，分配就要计入接手人本月已分，
 * 下一位才按已分少的先给。认法：这位客户最近一次进公海之后有一条 pool-restore 审计（单条记 entityId，批量记在 detail.ids）。
 * 没进公海 / 没恢复过 = false，保持原来公海分配不计数。
 */
export async function 恢复过要计数(db: Pick<Prisma.TransactionClient, "customerPool" | "auditLog">, customerId: string, 自?: Date | null): Promise<boolean> {
  // 起点：客户在客户公海 = 它进公海那刻；客户不在公海（线索公海里的项目）= 项目进公海那刻（自）
  const 池 = await db.customerPool.findUnique({ where: { customerId }, select: { at: true } });
  const 起 = 池?.at ?? 自;
  if (!起) return false;
  const n = await db.auditLog.count({
    where: {
      action: "pool-restore", entity: "Customer", at: { gte: 起 },
      OR: [{ entityId: customerId }, { detail: { contains: customerId } }],
    },
  });
  return n > 0;
}
