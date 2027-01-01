/**
 * 「财务管理」关着时项目详情「可开票金额」那一格（1217A-211 审后修）：关着没有 结算 卡，数、币种、悬停算式由服务端用同一个 可开票金额() 算好单独给，
 * 界面不再自己算。口径和 196 之前页面上自己算的那份逐字一致：扣的口径只在「去勾选」开着时才看 费用口径of()，悬停写合同金额减去实际要减的费用
 */
import { 可开票币种, 可开票金额, type 费用扣口径 } from "@/lib/project-core/invoice-amount";
import { 算式文字 } from "@/packs/finance/lib/fee-formula";

export type 关着可开票格 = { 值: number | null; 币种: string; 算式: string };

export function 关着可开票格of(
  行: { contractAmount: number | null; contractCurrency: string | null; currency: string; brokerFee: number | null; otherFee: number | null; invoiceAmountOverride: number | null },
  扣: 费用扣口径 | undefined,
): 关着可开票格 {
  const r = 可开票金额({ contractAmount: 行.contractAmount, brokerFee: 行.brokerFee ?? null, otherFee: 行.otherFee ?? null, invoiceAmountOverride: 行.invoiceAmountOverride ?? null }, 扣);
  return { 值: r.值, 币种: 可开票币种({ contractCurrency: 行.contractCurrency, currency: 行.currency }), 算式: 算式文字(undefined, 扣) };
}
