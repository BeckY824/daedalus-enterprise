"use client";
/** 回款行上的银行手续费（T-1638）：财务确认过的外币到账，被银行扣掉的那部分记在这里，合同就按收齐算。看得到这笔钱的人都看得到，只有能确认回款的人能记、能改 */
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button, InputNumber } from "antd";
import { 金额 } from "@/lib/currency";
import { 记手续费Action } from "@/packs/finance/ui/projects/id/proof-actions";
import { useViewAs } from "@/app/(app)/projects/[id]/view-only";

export function BankFee({ paymentId, 币种, 现, 能记: 可记 }: { paymentId: string; 币种: string; 现: number | null; 能记: boolean }) {
  const router = useRouter();
  const 能记 = !useViewAs() && 可记;
  const [开, set开] = useState(false);
  const [数, set数] = useState<number | null>(null);
  const [忙, set忙] = useState(false);
  const [错, set错] = useState("");
  if (现 == null && !能记) return null;
  const 存 = async (值: number | null) => {
    if (忙) return;
    set忙(true); set错("");
    try {
      const r = await 记手续费Action(paymentId, 值, 现);
      if (!r.ok) { set错(r.error); return; }
      set开(false);
      router.refresh();
    } catch { set错("没存上，网络可能断了，再点一次"); } finally { set忙(false); }
  };
  return (
    <div className="pay-fee" data-testid="pay-fee">
      {现 != null && <span className="muted" data-testid="pay-fee-now">银行手续费 {金额(现, 币种)}</span>}
      {能记 && !开 && <Button type="link" size="small" className="pp-btn" data-testid="pay-fee-open" onClick={() => { set数(现); set错(""); set开(true); }}>{现 == null ? "记银行手续费" : "改"}</Button>}
      {能记 && 开 && (
        <>
          <InputNumber autoFocus size="small" className="pay-fee-in" min={0} precision={2} controls={false} value={数} disabled={忙} aria-label={`银行手续费（${币种}）`} placeholder="扣了多少" suffix={币种}
            onChange={(v) => { set数(v); set错(""); }} onPressEnter={() => { if (数) void 存(数); }} />
          <Button type="link" size="small" className="pp-btn" loading={忙} disabled={忙 || !数} data-testid="pay-fee-save" onClick={() => void 存(数)}>保存</Button>
          {现 != null && <Button type="link" size="small" danger className="pp-btn" disabled={忙} data-testid="pay-fee-clear" onClick={() => void 存(null)}>清掉</Button>}
          <Button type="link" size="small" className="pp-btn" disabled={忙} onClick={() => { set开(false); set错(""); }}>取消</Button>
          <span className="muted pay-fee-tip">合同价里已含、客户承担的那部分；记了就按收齐算，到账金额不变</span>
        </>
      )}
      {错 && <span role="alert" className="pf-err" data-testid="pay-fee-error">{错}</span>}
    </div>
  );
}
