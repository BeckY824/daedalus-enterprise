"use client";

/** 提成卡上「按公式」的几行（T-0699）：口径和白话算式、各行怎么算出来的。给多少看多少：没带算式、快照（只给合计的人）就不摆 */
import type { 提成卡 } from "@/packs/finance/lib/commission";
import type { 公式快照 } from "@/packs/finance/lib/commission-formula";
import { 快照白话, 快照行话, 快照限额话 } from "@/packs/finance/lib/commission-formula-words";

/** 已经按公式固定的，念固定时的那个公式，不念后来改的 */
export function 公式口径行({ t }: { t: 提成卡 }) {
  const 当时 = t.公式?.实际;
  const 话 = t.隐底价 ? null : 当时 ? 当时.快照 && 快照白话(当时.快照) : t.公式?.算式;
  return (
    <div className="pd-cm-row" data-testid="commission-basis">
      <span className="pd-cm-k">结算口径</span>
      <span className="pd-cm-any">按公式{话 && <span className="pd-cm-tier-k">（{话}）</span>}</span>
    </div>
  );
}

export function 公式明细行({ 快照, 钱 }: { 快照?: 公式快照; 钱: (n: number) => string }) {
  if (!快照) return null;
  return (
    <div className="pd-cm-tiers" data-testid="commission-formula-lines">
      {快照.行.map((x, i) => <div key={i}><span className="pd-cm-tier-k">第 {i + 1} 行</span><span className="pd-cm-any">{快照行话(x, 钱)}</span><span>= {钱(x.提成)}</span></div>)}
      {快照限额话(快照, 钱).map((x) => <div key={x} className="pd-cm-tier-k">{x}</div>)}
    </div>
  );
}
