/**
 * 外币到账被银行扣的手续费（T-1638）：合同价里已含、由客户承担。到账照记实收，手续费只用来补「还差」——
 * 到账 + 手续费够了就算收齐；到账合计、多收、可退、业绩、提成都只认真到账，这里不碰。纯函数。
 */
import type { 到账, 退款, 阶段 } from "@/packs/finance/lib/board/money";

/** 外币才有银行手续费 */
export const 能有手续费 = (币种: string): boolean => 币种 !== "CNY";

/** 这几笔到账（确认过、没退光的）带的手续费，一个币种 */
export function 手续费合(到账们: readonly 到账[], 退款们: readonly 退款[], 币种: string): number {
  return 到账们.reduce((n, p) => {
    if (!p.费分 || !p.已确认 || p.币种 !== 币种) return n;
    const 退 = 退款们.reduce((s, r) => (r.已确认 && r.paymentId === p.id ? s + r.金额分 : s), 0);
    return p.金额分 > 退 ? n + p.费分 : n;
  }, 0);
}

/** 真到账冲完以后，手续费按段的先后补到还差的段上；补不完的不算预收。阶段们是同一个币种的 */
export function 手续费抵(阶段们: readonly 阶段[], 每段: ReadonlyMap<string, number>, 到账们: readonly 到账[], 退款们: readonly 退款[]): Map<string, number> {
  const 出 = new Map(每段);
  let 剩 = 阶段们.length ? 手续费合(到账们, 退款们, 阶段们[0].币种) : 0;
  for (const s of [...阶段们].sort((a, b) => a.序 - b.序)) {
    const 收 = 出.get(s.id) ?? 0, 数 = Math.max(0, Math.min(剩, s.金额分 - 收));
    if (数) { 出.set(s.id, 收 + 数); 剩 -= 数; }
  }
  return 出;
}
