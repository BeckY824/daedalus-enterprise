/**
 * 项目详情总览卡里的自定义费用（1217A-196）：服务端按「我」算好交给界面。只在「财务管理」开着、结算卡有的时候出（结算格of 的 费用卡取 参数）。
 *   字段们 = 读项目费用() 的结果（看不到的字段整个不在，不是前端藏）；算式 = 可开票金额的人话，看不到的在减字段不露名字；
 *   币种不同 = 有几项自定义费用币种和合同币种不同、没减（财务手改过的项目按手改值，不提这个）
 */
import { 读项目费用, type 项目费用格 } from "@/packs/finance/lib/fee-values";
import { 读承接联系人, type 承接联系人读 } from "@/lib/project/broker-contact";
import type { 算法包 } from "@/packs/finance/lib/fee-algo";
import { 算式文字 } from "@/packs/finance/lib/fee-formula";
import { 可开票金额, type 可开票底子 } from "@/lib/project-core/invoice-amount";
import { 费用口径of } from "@/packs/finance/lib/invoiced-state";
import type { 谁 } from "@/lib/enterprise/permissions";

export type 费用卡 = { 字段们: 项目费用格[]; 算式: string; 币种不同: number; /** 居间费承接联系人（T-0499）：财务管理开着才有；关着 / 读不到 = 不传 */ 承接联系人?: Extract<承接联系人读, { 显示: true }> };

export const 费用卡取 = (me: 谁) => async (行: { id: string } & Partial<可开票底子>, 包?: 算法包): Promise<费用卡> => {
  const 读 = await 读项目费用(me, 行.id);
  const 字段们 = 读.ok ? 读.字段们 : [];
  const 联 = await 读承接联系人(me, 行.id);
  const 见 = new Set(字段们.map((f) => f.字段Id));
  const 在减 = 包?.字段们 ?? [];
  const 扣 = 费用口径of();
  const 币不同 = 包 ? (可开票金额({ contractAmount: 行.contractAmount ?? null, brokerFee: 行.brokerFee ?? null, otherFee: 行.otherFee ?? null, invoiceAmountOverride: 行.invoiceAmountOverride ?? null, contractCurrency: 行.contractCurrency, currency: 行.currency, 自定义费用: 包.值of(行.id) }, 扣, 包.算法).币种不同 ?? 0) : 0;
  return { 字段们, 算式: 算式文字(包?.算法, 扣, 在减.filter((f) => 见.has(f.id)).map((f) => f.name), 在减.filter((f) => !见.has(f.id)).length), 币种不同: 币不同, ...(联.ok && 联.值.显示 ? { 承接联系人: 联.值 } : {}) };
};
