/** 回款确认、撤销各自的原子一步（从 proof-db.ts 搬出，守行数） */
import type { 包库型 } from "@/lib/pack-db";
import type { 无凭证原因 } from "@/lib/project-core/proof-rules";

/** 确认的原子一步：只有「还没确认」的行会被改，同时来两个只有一个 count = 1。db 可以是另开的连接（用例就这么测） */
export async function 条件确认(db: Pick<包库型<"财务">, "entProjectPayment">, paymentId: string, 确认人: string, 时刻: Date, 无凭证: 无凭证原因 | null = null): Promise<boolean> {
  return (await db.entProjectPayment.updateMany({ where: { id: paymentId, confirmedAt: null }, data: { confirmedById: 确认人, confirmedAt: 时刻, noProofKind: 无凭证 } })).count === 1;
}
/** 撤销的原子一步：只有「已确认」的行会被改 */
export async function 条件撤销(db: Pick<包库型<"财务">, "entProjectPayment">, paymentId: string, 清转抵 = false): Promise<boolean> {
  return (await db.entProjectPayment.updateMany({ where: { id: paymentId, confirmedAt: { not: null } }, data: { confirmedById: null, confirmedAt: null, noProofKind: null, bankFee: null, ...(清转抵 ? { offsetAmount: null } : {}) } })).count === 1;
}
