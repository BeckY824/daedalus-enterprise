/**
 * 撤销领取 / 撤销分配要把客户公海那一行原样放回（T-1272）：出公海时这一行就删了，入池原因、放进人、进公海前的客户状态、号码不全
 * 别处没有整份留痕，删之前记进操作日志（一位一行，同项目进公海的清组员快照）。撤销按领取行的时刻认是哪一次；
 * 没记的（以前领的）照旧写「手动」。入池时刻另有算法（restore-count.ts 重建公海时刻）
 */
import type { Prisma } from "@/generated/prisma";

/** 只给撤销读，操作日志里不列（log-read.ts、audit-targets.ts） */
export const 出公海那一行动作 = "pool-exit-row";

type 那一行 = Pick<Prisma.CustomerPoolUncheckedCreateInput, "reason" | "userId" | "prevCustStatus" | "phoneIncomplete">;

/** 出公海删行：同一笔事务里先记后删。领取时刻 = 这次写的 CustomerClaim.at */
export async function 出公海删行(tx: Prisma.TransactionClient, customerId: string, 操作人: string, 领取时刻: Date): Promise<void> {
  const 行 = await tx.customerPool.findUnique({ where: { customerId }, select: { reason: true, userId: true, prevCustStatus: true, phoneIncomplete: true } });
  if (行) {
    const 名 = (await tx.user.findUnique({ where: { id: 操作人 }, select: { name: true } }))?.name ?? "系统";
    await tx.auditLog.create({
      data: {
        userId: 操作人, userName: 名, action: 出公海那一行动作, entity: "Customer", entityId: customerId,
        summary: "记下出公海前的入池原因（撤销时还原）", detail: JSON.stringify({ 领取: 领取时刻.toISOString(), 行 }),
      },
    });
  }
  await tx.customerPool.deleteMany({ where: { customerId } });
}

/** 这次领取 / 分配出公海前的那一行；没记回 null。领取时刻没给（领取行不是这次的）也回 null */
export async function 出公海前那一行(tx: Pick<Prisma.TransactionClient, "auditLog">, customerId: string, 领取时刻: Date | undefined): Promise<那一行 | null> {
  if (!领取时刻) return null;
  const 记 = await tx.auditLog.findFirst({ where: { entity: "Customer", entityId: customerId, action: 出公海那一行动作 }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { detail: true } });
  try {
    const d = JSON.parse(记?.detail ?? "{}") as { 领取?: unknown; 行?: 那一行 };
    return d.领取 === 领取时刻.toISOString() && d.行 ? d.行 : null;
  } catch { return null; }
}
