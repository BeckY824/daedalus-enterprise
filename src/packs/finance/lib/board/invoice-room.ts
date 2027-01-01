/** 开票申请表单上的「合同还能开」（T-1390）：可开票金额、已开票合计都用发票卡那一套，再减在途申请。只提醒，不拦提交 */
import { 读项目 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 改写合同列 } from "@/lib/project/contracts-db";
import { 开票分母含算法 } from "@/packs/finance/lib/fee-algo";
import { 费用口径of } from "@/packs/finance/lib/invoiced-state";
import { 发票合计们 } from "@/packs/finance/lib/proof-invoice-sum";
import { 分, 填了合同金额 } from "@/packs/finance/lib/board/money";

const prisma = 包库("财务");

export async function 还能开of(projectId: string, 申请们: readonly { status: string; amount: number; currency: string }[]): Promise<{ 数: number; 币种: string } | null> {
  const 原 = await 读项目("财务").project.findUnique({ where: { id: projectId }, select: { id: true, currency: true, contractCurrency: true, contractAmount: true, brokerFee: true, otherFee: true, invoiceAmountOverride: true, invoicedAmount: true } });
  if (!原) return null;
  const p = (await 改写合同列([原]))[0];
  if (!填了合同金额(p.contractAmount)) return null;
  const 可开 = await 开票分母含算法(prisma, p, 费用口径of());
  if (可开 == null) return null;
  const 币种 = p.contractCurrency || p.currency;
  const 已开 = await 发票合计们(prisma, p);
  const 占 = [已开.币种 === 币种 ? 已开.数 ?? 0 : 0, ...申请们.filter((x) => x.status === "待开" && x.currency === 币种).map((x) => x.amount)];
  return { 数: Math.max(0, 分(可开) - 占.reduce((a, x) => a + 分(x), 0)) / 100, 币种 };
}
