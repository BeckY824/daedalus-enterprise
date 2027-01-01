"use client";
/** 渠道详情里的充值合计、消耗合计、余额和「提醒线」（T-1135）。数从投入记录现算，录一笔、删一笔跟着变 */
import { useState } from "react";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import CurrencySelect from "@/components/CurrencySelect";
import SaveButton from "@/components/SaveButton";
import { useBusiness } from "@/lib/business-client";
import { 合计文字 } from "@/lib/currency";
import { 合计, 渠道余额 } from "@/packs/channels/lib/channel-stats";
import { setChannelBalanceLine } from "@/packs/channels/ui/actions";

type 投 = { amount: number; currency: string; kind?: string | null; date: string; 起算前?: boolean };

export default function BalanceBox({ channelId, 投入, 线, 线币种, 能改, 存了 }: {
  channelId: string; 投入: 投[]; 线?: number | null; 线币种?: string | null; 能改: boolean; 存了: () => void;
}) {
  const b = useBusiness();
  const [已存, set已存] = useState({ 线: 线 ?? null, 币种: 线币种 ?? b.currency });
  const [值, set值] = useState<number | null>(已存.线);
  const [币种, set币种] = useState(已存.币种);
  const 行 = 投入.filter((x) => !x.起算前).map((x) => ({ ...x, date: new Date(x.date) }));
  const 余 = 渠道余额(行);
  const 充 = 合计(行.filter((x) => x.kind === "充值"));
  const 钱 = (币: string, n: number) => 合计文字([{ 币种: 币, 合计: n }], b.currency);

  async function 存() {
    if (金额认不出(值)) return { ok: false, error: "提醒线认不出，填数字" };
    const res = await setChannelBalanceLine(channelId, 值, 币种);
    if (!res.ok) return res;
    set已存({ 线: 值, 币种 });
    存了();
    return { ok: true };
  }

  return (
    <div style={{ margin: "4px 0 12px" }}>
      {余.map((x) => {
        const 充值 = 充.find((y) => y.币种 === x.币种)?.合计 ?? 0;
        const 低 = 已存.线 !== null && 已存.币种 === x.币种 && x.合计 < 已存.线;
        return (
          <div key={x.币种} style={{ display: "flex", flexWrap: "wrap", gap: "8px 32px", marginBottom: 8 }}>
            {([["充值合计", 充值], ["消耗合计", Math.round((充值 - x.合计) * 100) / 100], ["余额", x.合计]] as const).map(([名, n]) => (
              <div key={名}>
                <div className="muted" style={{ fontSize: 12 }}>{名}</div>
                <div className="chan-num" style={{ fontSize: 20, fontWeight: 600, ...(名 === "余额" && 低 ? { color: "var(--danger)" } : {}) }}>{钱(x.币种, n)}</div>
              </div>
            ))}
          </div>
        );
      })}
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <span className="muted">提醒线</span>
        {能改 ? (
          <>
            <span>低于</span>
            <CurrencySelect aria-label="提醒线币种" value={币种} onChange={(v: string) => set币种(v)} />
            <AmountInput aria-label="提醒线金额" placeholder="不提醒" min={0} precision={2} style={{ width: 120 }} currency={币种} value={值} onChange={(v) => set值(typeof v === "number" || typeof v === "string" ? (v as number) : null)} />
            <span>提醒</span>
            <SaveButton 做={存}>保存</SaveButton>
          </>
        ) : (
          <span>{已存.线 === null ? "不提醒" : `低于 ${钱(已存.币种, 已存.线)} 提醒`}</span>
        )}
      </div>
    </div>
  );
}
