/** 回款合计（从 review-extras 挪出，T-1706）。纯函数，复盘页、数据页和 X³ 查回款共用同一个 */
import { 原到账编号 } from "./finance-board/origin-no";
import { 已取消项目 } from "@/lib/biz-core/finance-states";
import type { 已退款 } from "../stat-types";

/** 不算待回款的单：没成的项目合同不会再回款——线索流失，或已取消（丢单、纠纷取消、作废） */
export const 不催回款 = (p: { result: string | null; exceptionCategoryId?: string | null }): boolean =>
  p.result === "线索流失" || 已取消项目({ result: p.result, exceptionCategoryId: p.exceptionCategoryId ?? null });

export function 算回款(
  们: readonly {
    contractAmount: number | null;
    contractCurrency: string | null;
    /** 项目币种：合同没写币种时按它（同项目页） */
    currency?: string | null;
    result: string | null;
    /** 异常类别：分出纠纷取消、作废 */
    exceptionCategoryId?: string | null;
    entPayments: readonly { id?: string; currency: string; amount: number; fxRate?: number | null }[];
    /** 已确认的退款（财务板块开着才传）：只从已回款里减，待回款不动 */
    entRefunds?: readonly 已退款[];
    /** 多合同开着时合同合计里别的币种（金额第二刀 G）：本位币那份也要算待回款；关着没有 */
    别币?: readonly { 币种: string; 数: number }[];
  }[],
  本位币: string,
  /** 金额第二刀 C：「财务管理」开着且本位币是 CNY 时传 true：外币回款按各笔自己的汇率折进已回款，没有汇率的不进（数在 无率笔数）。不传 = 和以前完全一样 */
  折算 = false,
): { 已回款: number; 待回款: number; 外币项目: number; 无率笔数?: number; 减了退款?: true } {
  let 减了退款 = false;
  let 已回款 = 0;
  let 待回款 = 0;
  let 外币项目 = 0;
  let 无率笔数 = 0;
  for (const p of 们) {
    let 本币回 = p.entPayments.filter((x) => x.currency === 本位币).reduce((s, x) => s + x.amount, 0);
    let 冲待回 = 本币回;
    let 无率 = 0;
    const 合同币 = p.contractCurrency ?? p.currency ?? 本位币;
    if (折算 && 本位币 === "CNY") {
      // 外币回款先冲同币种的合同（美元合同的待回款由美元回款冲，不动人民币待回款）；项目里没有那个币种的合同时，才折人民币去冲主币种。没有汇率的不折、不冲，数在 无率笔数
      const 有合同币 = new Set<string>();
      if (p.contractAmount) 有合同币.add(合同币);
      for (const b of p.别币 ?? []) if (b.数 > 0) 有合同币.add(b.币种);
      for (const x of p.entPayments) {
        if (x.currency === 本位币) continue;
        if (typeof x.fxRate === "number" && x.fxRate > 0) {
          本币回 += x.amount * x.fxRate;
          if (!有合同币.has(x.currency)) 冲待回 += x.amount * x.fxRate;
        } else 无率++;
      }
      无率笔数 += 无率;
    } else 冲待回 = 本币回;
    const 有外币 = (折算 && 本位币 === "CNY" ? 无率 > 0 : p.entPayments.some((x) => x.currency !== 本位币)) || (!!p.contractAmount && 合同币 !== 本位币) || (p.别币 ?? []).some((b) => b.币种 !== 本位币 && b.数 > 0);
    if (有外币) 外币项目++;
    // 退款：外币按原到账那笔的汇率减；没算进已回款的（外币不折算 / 没汇率）也不减。待回款不动（纠纷取消全退不能变回待回款）
    let 退 = 0;
    for (const r of p.entRefunds ?? []) {
      const 原率 = p.entPayments.find((x) => x.id === 原到账编号(r.paymentId))?.fxRate;
      if (r.currency === 本位币) 退 += r.amount;
      else if (折算 && 本位币 === "CNY" && typeof 原率 === "number" && 原率 > 0) 退 += r.amount * 原率;
    }
    if (退) 减了退款 = true;
    已回款 += 本币回 - 退;
    const 本币合同 = (p.contractAmount && 合同币 === 本位币 ? p.contractAmount : 0) + (p.别币 ?? []).filter((b) => b.币种 === 本位币).reduce((s, b) => s + b.数, 0);
    if (本币合同 && !不催回款(p))
      待回款 += Math.max(0, 本币合同 - 冲待回);
  }
  if (减了退款) 已回款 = Math.round(已回款 * 100) / 100;
  const 退记 = 减了退款 ? { 减了退款: true as const } : {};
  return 折算 && 本位币 === "CNY" ? { 已回款: Math.round(已回款 * 100) / 100, 待回款: Math.round(待回款 * 100) / 100, 外币项目, 无率笔数, ...退记 } : { 已回款, 待回款, 外币项目, ...退记 };
}
