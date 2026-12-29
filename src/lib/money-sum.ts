/** 按币种合计（从 review/metrics 挪出，T-1706）。纯函数。和 lib/currency 的同名函数口径不同（这里跳 0、两位小数、带别币），别混用 */
import type { 币种合计 } from "@/lib/enterprise/channel-stats";

const 分 = (x: number) => Math.round(x * 100) / 100;

/** 按币种加（跳过 0、两位小数、大的在前）。同 channel-stats.ts 合计 */
export function 按币种合计(行: readonly { amount: number; currency: string; 别币?: readonly { 币种: string; 数: number }[] }[]): 币种合计[] {
  const m = new Map<string, number>();
  for (const r of 行) {
    const v = Number(r.amount) || 0;
    if (v !== 0) m.set(r.currency, (m.get(r.currency) ?? 0) + v);
    // 多合同开着：合同合计里别的币种各进各的合计（金额第二刀 G）；关着没有这一项
    for (const b of r.别币 ?? []) if (b.数 !== 0) m.set(b.币种, (m.get(b.币种) ?? 0) + b.数);
  }
  return [...m.entries()].map(([币种, 合]) => ({ 币种, 合计: 分(合) })).sort((a, b) => b.合计 - a.合计);
}
