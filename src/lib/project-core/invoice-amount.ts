/**
 * 可开票金额（客户 E-628 口径，纯函数，列表 / 详情 / 勾已开票留痕共用）：
 *   可开票金额 = 合同金额 − 居间费 − 其他费用（居间费、其他费用空按 0，和合同金额同币种）
 *   合同金额没填（空）→ 算不出，显示「—」；0 算已填
 *   财务手改过（invoiceAmountOverride 有值）→ 以手改值为准，并标「已手改」
 * 不存库：只有手改值落库，公式值随合同金额、居间费、其他费用现算，历史不补录
 */
export type 可开票底子 = {
  contractAmount: number | null;
  brokerFee: number | null;
  otherFee: number | null;
  invoiceAmountOverride: number | null;
  /** 可开票算法（1217A-187）才用：项目币种、合同币种（和自定义费用比币种）；不传 = 当同币种 */
  contractCurrency?: string | null;
  currency?: string;
  /** 这个项目的自定义费用值（只有「算法」模式用；没填的字段不用列、按 0）；调用方只放有权看的人也该算到的——算法是对全员一个数，见 fee-algo.ts */
  自定义费用?: readonly { 字段Id: string; 金额: number | null; 币种: string }[];
};

export type 可开票结果 = { 值: number | null; 手改: boolean; /** 自定义费用里币种和合同币种不同、没减的项数（0 不出现这个键） */ 币种不同?: number };

/** 去掉浮点尾巴（0.1 + 0.2 之类），保留两位小数 */
export const 两位 = (n: number) => Math.round(n * 100) / 100;

/** 哪些费用参与扣减（金额第二刀 F：去勾选能力开关开着时，居间费跟「财务管理」、其他费用不再扣；没传 = 都扣，和改前一样） */
export type 费用扣口径 = { 居间费: boolean; 其他费用: boolean };

/**
 * 可开票算法设置（1217A-187，fee-algo.ts 从库里读出来、整个服务端只有这一份）：不传 = 和改前一字不差。
 *   模式「合同金额」= 可开票金额就是合同金额，不减任何成本项；
 *   模式「算法」= 合同金额减所勾成本项：系统字段居间费、其他费用（还要过 费用扣口径 那道开关），加启用中的自定义字段（字段Ids 里只放启用的）
 */
export type 可开票算法 = { 模式: "合同金额" | "算法"; 居间费: boolean; 其他费用: boolean; 字段Ids: ReadonlySet<string> };

export function 可开票金额(p: 可开票底子, 扣?: 费用扣口径, 算法?: 可开票算法): 可开票结果 {
  if (p.invoiceAmountOverride != null) return { 值: p.invoiceAmountOverride, 手改: true };
  if (p.contractAmount == null) return { 值: null, 手改: false };
  if (算法?.模式 === "合同金额") return { 值: 两位(p.contractAmount), 手改: false };
  const 居 = (扣 && !扣.居间费) || (算法 && !算法.居间费) ? 0 : (p.brokerFee ?? 0);
  const 他 = (扣 && !扣.其他费用) || (算法 && !算法.其他费用) ? 0 : (p.otherFee ?? 0);
  let 自 = 0;
  let 币不同 = 0;
  if (算法 && p.自定义费用) {
    const 合币 = p.contractCurrency || p.currency;
    for (const f of p.自定义费用) {
      if (!算法.字段Ids.has(f.字段Id)) continue; // 停用的、没勾的：不减
      if (f.金额 == null || f.金额 === 0) continue; // 没填 = 按 0；填 0 不比币种
      if (合币 && f.币种 !== 合币) { 币不同 += 1; continue; } // 币种不同：不减、不按 1:1 混，数一下告诉界面
      自 += f.金额;
    }
  }
  return { 值: 两位(p.contractAmount - 居 - 他 - 自), 手改: false, ...(币不同 ? { 币种不同: 币不同 } : {}) };
}

/** 开票%用的分母 = 可开票金额的值（手改以手改值为准）；合同金额没填 = null。结算卡、开票列表共用，不看结算状态 */
export const 开票比分母 = (p: Partial<可开票底子>, 扣?: 费用扣口径, 算法?: 可开票算法): number | null =>
  可开票金额({ contractAmount: p.contractAmount ?? null, brokerFee: p.brokerFee ?? null, otherFee: p.otherFee ?? null, invoiceAmountOverride: p.invoiceAmountOverride ?? null, contractCurrency: p.contractCurrency, currency: p.currency, 自定义费用: p.自定义费用 }, 扣, 算法).值;

/** 币种：和合同金额同币种；合同金额没填 / 没币种时落项目的币种 */
export const 可开票币种 = (p: { contractCurrency: string | null; currency: string }): string => p.contractCurrency || p.currency;

/** 手改值要填的原因最多几个字 */
export const 手改原因上限 = 200;

/** 手改交上来的金额：空 = 恢复按公式算（null）；要是不小于 0 的有限数 */
export function 认手改金额(v: unknown): { ok: true; 值: number | null } | { ok: false; error: string } {
  if (v === null || v === undefined || v === "") return { ok: true, 值: null };
  const n = typeof v === "number" ? v : Number.NaN;
  if (!Number.isFinite(n) || n < 0 || n > 1e12) return { ok: false, error: "可开票金额要填不小于 0 的数字" };
  return { ok: true, 值: 两位(n) };
}
