/** 首款 / 结清两道拦、节点必填要的财务数据（T-1056）。总开关关着第一行就返回，新表一行不读 */
import type { Prisma } from "@/generated/prisma";
import { 财务板块开着 } from "./switch";
import { 换合同合计 } from "../contracts-db";
import { 订单展示金额含来源, 订单金额列of } from "@/lib/project/order-amount";
import { 结算开着 } from "../settle-switch";
import { type 财务必填数据 } from "./required-slots";

export type 免查读库 = Pick<Prisma.TransactionClient, "entProjectFinance" | "entPaymentStage" | "project" | "entProjectContract">;

/** 关着 = {}（展开后和原来一样）。没有那一行、没有付款阶段都当「没有」，不放过 */
export async function 读财务必填(tx: 免查读库, projectId: string): Promise<{ 财务?: 财务必填数据 }> {
  if (!财务板块开着()) return {};
  const [财务, 段们] = await Promise.all([
    tx.entProjectFinance.findUnique({ where: { projectId }, select: { platformOrder: true, noDeposit: true, invoiceWish: true, actualSettledAt: true, suggestedPrice: true } }),
    tx.entPaymentStage.findMany({ where: { projectId, voidedAt: null } }),
  ]);
  // 全款只拿来核各段加起来够不够：没有付款阶段就不读
  const 全款 = 段们.length ? await 读全款(tx, projectId) : null;
  return { 财务: { 财务, 段们, 全款, 有建议价: 财务?.suggestedPrice != null } };
}

/** 这一单按订单该收多少（lib/project/order-amount.ts 的口径：结算已确认认结算金额，否则合同金额，多份合同取合计）。只有预计金额、或合同有多个币种 = 不知道 */
async function 读全款(tx: 免查读库, projectId: string): Promise<{ 数: number; 币种: string } | null> {
  const 结算开 = 结算开着();
  const 行 = await tx.project.findUnique({ where: { id: projectId }, select: { id: true, ...订单金额列of(结算开) } });
  if (!行) return null;
  const [带] = await 换合同合计([行], tx);
  const { 数, 币种, 来源 } = 订单展示金额含来源({ ...带, phase: "订单" }, 结算开);
  if (来源 === "预计" || (来源 === "合同" && 带.别币?.length)) return null;
  return { 数, 币种 };
}
