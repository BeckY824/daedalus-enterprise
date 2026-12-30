/**
 * 回款行上的财务确认状态。财务看过 只在财务板块和财务确认都开着时服务端才给（payment-db），关一个就什么都不多写。
 * 已确认的：凭证那一行（确认行在）或外币汇率那一行已经写了，不写第二遍。被退回的凭证由 ProofFiles 写「N 个被退回」。
 */
import { 汇率已锁 } from "@/packs/finance/lib/payment-fx";
import { 待财务确认 } from "@/packs/finance/lib/payment-pct";
import type { 回款 } from "@/packs/finance/lib/payment-db";

export function PayCheckState({ x, 确认行在 }: { x: 回款; 确认行在: boolean }) {
  if (x.财务看过 === undefined) return null;
  if (待财务确认(x)) return <span className="pay-fx-todo" data-testid="pay-check">待财务确认</span>;
  if (确认行在 || (x.fxRate !== undefined && x.currency !== "CNY" && 汇率已锁(x))) return null;
  return <span className="muted" data-testid="pay-check">已确认</span>;
}
