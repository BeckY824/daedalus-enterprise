/** 首款 / 结清两道拦、节点必填要的财务数据（T-1056）。总开关关着第一行就返回，新表一行不读 */
import type { Prisma } from "@/generated/prisma";
import { 财务板块开着 } from "./switch";
import { 合同金额们of } from "../contracts-db";
import { type 财务必填数据 } from "./required-slots";

export type 免查读库 = Pick<Prisma.TransactionClient, "entProjectFinance" | "entPaymentStage" | "project" | "entProjectContract">;

/** 关着 = {}（展开后和原来一样）。没有那一行、没有付款阶段都当「没有」，不放过 */
export async function 读财务必填(tx: 免查读库, projectId: string): Promise<{ 财务?: 财务必填数据 }> {
  if (!财务板块开着()) return {};
  const [财务, 段们] = await Promise.all([
    tx.entProjectFinance.findUnique({ where: { projectId }, select: { platformOrder: true, noDeposit: true, invoiceWish: true, actualSettledAt: true, suggestedPrice: true } }),
    tx.entPaymentStage.findMany({ where: { projectId, voidedAt: null }, select: { triggerEvent: true, retention: true, percent: true, amount: true, currency: true } }),
  ]);
  // 合同总额只拿来核各段加起来够不够全款：没有付款阶段就不读
  const 行 = 段们.length ? await tx.project.findUnique({ where: { id: projectId }, select: { id: true, contractAmount: true, contractCurrency: true, currency: true } }) : null;
  const 合 = 行 ? (await 合同金额们of([行], tx)).get(projectId) : null;
  const 全款 = 合 && !合.多币种 && 合.数 != null && 合.币种 ? { 数: 合.数, 币种: 合.币种 } : null;
  return { 财务: { 财务, 段们, 全款, 有建议价: 财务?.suggestedPrice != null } };
}
