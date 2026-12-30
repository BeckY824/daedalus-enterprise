/**
 * 付款阶段「开没开」（定稿二-5）。库里没记哪张发票对哪一段，所以按这一单已开票金额从第一段往后盖，一种币一条线。
 * 发票们只传没作废的；红字发票金额是负数，合计里自然减掉。有发票没录金额就说不准，回 null。
 */
import { 分 } from "@/packs/finance/lib/board/money";

export type 开票状态 = "已开" | "部分开" | "没开" | null;

export function 各段开票(段们: readonly { id: string; currency: string; amount: number | null }[], 发票们: readonly { currency: string; amount: number | null }[]): Map<string, 开票状态> {
  const 说不准 = 发票们.some((t) => t.amount == null);
  const 余 = new Map<string, number>();
  for (const t of 发票们) 余.set(t.currency, (余.get(t.currency) ?? 0) + 分(t.amount ?? 0));
  return new Map(段们.map((s) => {
    const 额 = 分(s.amount ?? 0);
    if (说不准 || 额 <= 0) return [s.id, null];
    const 剩 = 余.get(s.currency) ?? 0, 盖 = Math.min(Math.max(剩, 0), 额);
    余.set(s.currency, 剩 - 盖);
    return [s.id, 盖 >= 额 ? "已开" : 盖 > 0 ? "部分开" : "没开"];
  }));
}
