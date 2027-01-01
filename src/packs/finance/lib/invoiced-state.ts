/**
 * 「已开票」状态怎么读（金额第二刀 D，1214A）：去掉已开票勾选后，开票页、项目详情、结算页、AI 查询、合并拦截、导入撤回拦截
 * 全部从这里读「已开不开」，别处不再直接读 Project.invoiced。
 *
 *   - 能力开关 invoice-by-amount（库里 enterprise.cap.invoice-by-amount，没设 = 关，显式 true 才开；按授权模式还要授权文件含它）。
 *     关着 = 和改前一字不差（读旧勾选列）；开着 = 读「已开票金额 > 0」。答应 Even 12-22 才去勾选，部署只带开关、不带日期。
 *   - 以后换成「发票合计」：只改 已开票合计 一个函数，别处不动。
 *   - 旧列 invoiced / invoicedAt / invoicedById 保留不写、不删、不迁移。
 */
import { 分片 } from "@/lib/sql-chunk";
import { 其他费用已迁出镜像 } from "@/packs/finance/lib/fee-other-mirror";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 开票按金额开着 } from "@/lib/project-core/invoice-by-amount-switch";
import { 发票合计生效 } from "@/lib/project-core/proof-switch";
import type { 费用扣口径 } from "@/lib/project-core/invoice-amount";
import type { 开票三态 } from "@/lib/project-core/invoiced-words";

export { 开票按金额键, 开票按金额开着 } from "@/lib/project-core/invoice-by-amount-switch";

/**
 * 已开票合计（金额第二刀 M）：行里的 invoicedAmount。有有效发票的项目（凭证开着）这一格已由 proof-db 的 改写已开票列 换成发票合计，
 * 所以内存里的读者先 改写已开票列 再问这里；库里筛选的读者用下面的 开票条件（同一把尺）。没有发票 / 开关关着 = 手填数
 */
export const 已开票合计 = (p: { invoicedAmount?: number | null }): number | null => p.invoicedAmount ?? null;

/** 已开不开：按金额开着 = 已开票合计 > 0；关着 = 旧勾选 */
export function 已开票了(p: { invoiced?: boolean | null; invoicedAmount?: number | null }, 按金额: boolean): boolean {
  if (!按金额) return !!p.invoiced;
  return (已开票合计(p) ?? 0) > 0;
}

/** 原来勾过已开票、但没有已开票金额（去勾选后要让人看到，不静默丢）；关着时不适用 */
export const 原勾没填金额 = (p: { invoiced?: boolean | null; invoicedAmount?: number | null }, 按金额: boolean): boolean =>
  按金额 && !!p.invoiced && (已开票合计(p) ?? 0) <= 0;


// 常量放在 invoiced-words.ts（不碰库，界面共用）；这里转出，服务端照旧从本文件取
export { 原勾没填金额话, 开票三态们, 开票三态字, type 开票三态 } from "@/lib/project-core/invoiced-words";

/**
 * 未开 / 部分 / 已开满 / 币种不同（按金额算，开票页筛选用）：
 *   已开票合计空或 ≤ 0 = 未开；两边币种都有且不同 = 币种不同；已开票合计 ≥ 可开票金额（可开票金额 ≤ 0 也算满）= 已开满；
 *   其余（含可开票金额算不出）= 部分
 */
export function 开票状态of(已开票: number | null | undefined, 可开票: number | null | undefined, 已开币种?: string | null, 可开币种?: string | null): 开票三态 {
  if (已开票 == null || !Number.isFinite(已开票) || 已开票 <= 0) return "none";
  if (已开币种 && 可开币种 && 已开币种 !== 可开币种) return "currency";
  if (可开票 == null || !Number.isFinite(可开票)) return "partial";
  return 已开票 >= 可开票 ? "full" : "partial";
}

/**
 * 居间费、其他费用现在摆不摆、扣不扣（金额第二刀 F，E-1146 第 3、4 条；服务端读，客户端拿结果）：
 *   去勾选能力开关关着 = 都摆都扣（和改前一字不差）；
 *   开着 = 居间费跟「财务管理」（开着照旧摆照旧扣、关着不摆不扣，可开票金额 = 合同金额），其他费用去掉（不摆不扣，库里已有的数不删）
 */
export function 费用口径of(): 费用扣口径 {
  if (!开票按金额开着()) return { 居间费: true, 其他费用: true };
  return { 居间费: 结算开着(), 其他费用: false };
}

/**
 * 库里查「没开票 / 已开票」的条件（开票页筛选、项目合并候选用）：去勾选关着读旧勾选；开着读已开票金额 > 0；
 * 发票合计生效（凭证开着 + 录金额）时：有一张有效（没作废）发票 = 已开；没有有效发票时，录过发票（哪怕全作废了）= 未开、合计 0，
 * 从没录过发票才看手填数（和 已开票合计of 同一把尺，页面显示和筛选对得上）。关着一字不差、不多一句查询
 */
export const 开票条件 = {
  /** 清零们 = 红字冲到合计 0 的项目（proof-db 的 红冲清零号们）：有有效发票也算没开 */
  没开: (清零们: readonly string[] = []) => {
    if (!开票按金额开着()) return { invoiced: false };
    const 手 = { OR: [{ invoicedAmount: null }, { invoicedAmount: { lte: 0 } }] };
    if (!发票合计生效()) return 手;
    const 没发票 = { AND: [{ entInvoices: { none: { voidedAt: null } } }, { OR: [{ entInvoices: { some: {} } }, ...手.OR] }] };
    const 清零 = [];
    for (const 段 of 分片(清零们)) 清零.push({ id: { in: 段 } });
    return 清零.length ? { OR: [没发票, ...清零] } : 没发票;
  },
  已开: (清零们: readonly string[] = []) => {
    if (!开票按金额开着()) return { invoiced: true };
    if (!发票合计生效()) return { invoicedAmount: { gt: 0 } };
    const 开过 = { OR: [{ entInvoices: { some: { voidedAt: null } } }, { AND: [{ entInvoices: { none: {} } }, { invoicedAmount: { gt: 0 } }] }] };
    const 清零 = [];
    for (const 段 of 分片(清零们)) 清零.push({ id: { notIn: 段 } });
    return 清零.length ? { AND: [开过, ...清零] } : 开过;
  },
};

type 查询字段 = { 列: string; 名: string; 型: "文本" | "数字" | "日期" | "枚举" | "真假" | "人" | "部门"; 取值?: readonly string[]; 同名?: true | "步名" };
/** AI 查询项目表的字段（金额第二刀 D、F）：开关开着时去掉「是否已开票」勾选和勾选时间、其他费用，居间费跟「财务管理」，加「已开票金额」；关着原样返回（其他费用已迁出时只去掉其他费用） */
export function 项目字段按开票开关(原: Record<string, 查询字段>): Record<string, 查询字段> {
  // 其他费用已迁成自定义字段（T-0499）：项目表这一列的值页面不再摆、算法不再扣，AI 也不给（镜像由 AI 查询入口先刷新，见 fee-other-mirror.ts）
  if (!开票按金额开着()) { if (!其他费用已迁出镜像()) return 原; const { 其他费用: _他, ...余 } = 原; return 余; }
  const { 已开票: _已, 开票勾选时间: _时, 其他费用: _他, 居间费, ...余 } = 原;
  return { ...余, 已开票金额: { 列: "invoicedAmount", 名: "已开票金额（大于 0 = 已开票）", 型: "数字" }, ...(费用口径of().居间费 && 居间费 ? { 居间费 } : {}) };
}
