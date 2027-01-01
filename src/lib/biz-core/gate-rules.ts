/**
 * 首款 / 结清两道拦的例外（T-1056，方案 v7 四-1）。纯规则，不碰库；拦和只提醒两种设置都先看这里。每种只免写明的那一项，其余照查：
 *   不要票 → 只免「已开票」；发货后付款、无定金 → 只免「首款到账」；
 *   平台单 → 免「首款到账」，结清时财务点的「按实际到账结清」代替已开票和收齐，结算确认照查
 */
import { 分 } from "@/lib/biz-core/cents";

export type 免查数据 = {
  /** EntProjectFinance 那一行；没有这一行 = 什么都没标，照查 */
  财务: { platformOrder: boolean; orderAmount: number | null; noDeposit: boolean; invoiceWish: string; actualSettledAt: Date | null } | null;
  /** 有效的付款阶段（没作废的）；一段都没有 = 不知道合同怎么写，照查 */
  段们: ReadonlyArray<{ triggerEvent: string | null; retention: boolean; percent: number | null; amount: number | null; currency: string }>;
  /** 合同总额；没填、有几种币 = null，按金额就对不上，照查 */
  全款: { 数: number; 币种: string } | null;
  /** 外贸项目（lib/project/foreign-line.ts）：以 PI 为准 */
  外贸?: boolean;
};

const 发货后的事件: readonly (string | null)[] = ["发货", "签收", "验收"];
/** 这几段加起来是不是全款：比例都填了且合计 100%，或金额都填了、和合同同一种币且合计等于合同总额。哪样都没填全 = 不是 */
function 够全款(段们: 免查数据["段们"], 全款: 免查数据["全款"]): boolean {
  if (段们.every((x) => x.percent != null) && Math.round(段们.reduce((s, x) => s + x.percent!, 0) * 100) === 100_00) return true;
  return !!全款 && 全款.数 > 0 && 段们.every((x) => x.amount != null && x.currency === 全款.币种) && 段们.reduce((s, x) => s + 分(x.amount!), 0) === 分(全款.数);
}
/** 合同写发货后才付款：除质保金外至少有一段，这些段都从发货或验收起算（「开票」「指定日期」看不出先后，不算）；各段连质保金加起来是全款才算（方案：各段合计＝应收），只录了一段的不算 */
export function 发货后才付({ 段们, 全款 }: Pick<免查数据, "段们" | "全款">): boolean {
  const 正 = 段们.filter((x) => !x.retention);
  return 正.length > 0 && 正.every((x) => 发货后的事件.includes(x.triggerEvent)) && 够全款(段们, 全款);
}
/** 「首款到账」这一步不要求有回款 */
export const 首款不要回款 = (d: 免查数据): boolean => !!d.财务?.platformOrder || !!d.财务?.noDeposit || 发货后才付(d);
/** 结清不查开票：客户不要票；外贸单没选「要票」也不查（T-1239）。内贸「还没定」照查 */
export const 不查开票 = (d: 免查数据): boolean => d.财务?.invoiceWish === "不要票" || (!!d.外贸 && d.财务?.invoiceWish !== "要票");
/** 平台单结清看「按实际到账结清」点没点，不看已开票和收齐；不是平台单 = null */
export const 平台结清点了 = (d: 免查数据): boolean | null => (d.财务?.platformOrder ? d.财务.actualSettledAt != null : null);
