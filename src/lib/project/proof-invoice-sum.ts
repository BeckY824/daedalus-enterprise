/** 录 / 改发票后回给界面的已开票合计和超开提醒。从 proof-db.ts 搬出（T-1056，只为它不再变长） */
import type { Prisma } from "@/generated/prisma";
import type { prisma } from "@/lib/prisma";
import { 口径 } from "./proof-switch";
import { 开票分母含算法 } from "./fee-algo";
import { 费用口径of } from "./invoiced-state";
import { 开票超可开票话 } from "./settle-view";
import { 已开票合计of, 超可开票, type 已开票合计结果 } from "./proof-rules";

type 项目行 = Parameters<typeof 开票分母含算法>[1] & { invoicedAmount: number | null; currency: string; contractCurrency: string | null };

export async function 发票合计们(tx: { entProjectInvoice: typeof prisma.entProjectInvoice }, p: 项目行): Promise<已开票合计结果> {
  const 全 = await tx.entProjectInvoice.findMany({ where: { projectId: p.id }, select: { amount: true, currency: true, voidedAt: true } });
  return 已开票合计of(p.invoicedAmount, 全.filter((i) => !i.voidedAt), p.contractCurrency || p.currency, 口径.发票录金额, 全.filter((i) => i.voidedAt).length);
}

/** 录 / 改发票后的超开提醒：已开票合计（同币种）超过可开票金额 = 一句话，只提醒、不拦（超开、预开票是有的）；币种对不上、算不出 = 不提 */
export async function 超开提醒(tx: Prisma.TransactionClient, p: 项目行, 合: 已开票合计结果): Promise<{ 提醒?: string }> {
  if (合.来源 !== "发票") return {};
  return 超可开票(合.数, await 开票分母含算法(tx, p, 费用口径of()), 合.币种, p.contractCurrency || p.currency) ? { 提醒: 开票超可开票话 } : {};
}
