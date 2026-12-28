/**
 * 导入单不计提成（T-1143，Even E-726：订单阶段成交即计、导入单不计）。
 * 认法：最近一次「进到订单阶段」的节点记录带 导入进订单记号（经导入改进订单，或导入时直接建在订单阶段）。
 * 手动进订单的不带记号；之后再导入补字段不会写进订单记录，照常计。历史老单没有记号，仍按线下结清 / 待判定打标走。
 */
import type { Prisma } from "@/generated/prisma";

export const 导入进订单记号 = "经导入进订单";

export async function 是导入单不计(db: Pick<Prisma.TransactionClient, "projectNodeLog">, projectId: string): Promise<boolean> {
  const 条 = await db.projectNodeLog.findFirst({
    where: { projectId, kind: "node", toPhase: "订单", OR: [{ fromPhase: null }, { fromPhase: { not: "订单" } }] },
    orderBy: [{ at: "desc" }, { id: "desc" }],
    select: { reason: true },
  });
  return 条?.reason === 导入进订单记号;
}
