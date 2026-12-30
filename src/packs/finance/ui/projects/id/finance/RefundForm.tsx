"use client";
/** 登记退款框（T-1056）：退款卡和付款阶段卡的「退款」用同一个。能退哪几笔由服务端给 */
import { 看别人时收 } from "@/components/ViewAsContext";
import { useEffect, useState } from "react";
import { useBusyRefresh } from "@/lib/busy-refresh";
import { Button, Input, Select } from "antd";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import { useConsequence } from "@/components/ConsequenceDialog";
import { 问同款退款再记, 没登记话 } from "@/components/pay-dup-confirm";
import { useFormDraft } from "@/components/FormDraft";
import { 给人看的错 } from "@/lib/action-error";
import { 没说原因 } from "@/lib/confirm-result";
import { 金额 } from "@/lib/currency";
import type { 退款卡数据 } from "@/packs/finance/lib/board/refund-card";
import { 发起退款Action } from "@/packs/finance/ui/projects/id/finance/refund-actions";
import { 付足话 } from "@/packs/finance/ui/projects/id/finance/contract-paid-words";

type 稿值型 = { paymentId: string | null; amount: number | null; reason: string; contractChangeId: string | null };

function RefundForm({ projectId, 可退, 合同付足, 变更们, 草稿键, 关 }: { projectId: string; 可退: 退款卡数据["可退"]; 合同付足?: 退款卡数据["合同付足"]; 变更们: 退款卡数据["变更们"]; 草稿键: string; 关: () => void }) {
  const [稿值, set稿值] = useState<稿值型>(() => ({ paymentId: 可退.length === 1 ? 可退[0].paymentId : null, amount: null, reason: "", contractChangeId: 变更们[0]?.id ?? null }));
  const [错, set错] = useState<string | null>(null);
  const [忙, set忙, 刷新] = useBusyRefresh(false);
  const [成了, set成了] = useState(false);
  const [问后果, 后果框] = useConsequence();
  // 成了不马上收框：刷新回来前页面还是旧的，收了就能再点一次
  useEffect(() => { if (成了 && !忙) 关(); }, [成了, 忙, 关]);
  const 稿 = useFormDraft({ 键: 草稿键, 值: 稿值, 带回: (v) => set稿值((d) => ({ ...d, ...v })) });
  const 改 = (v: Partial<稿值型>) => { set错(null); set稿值((d) => ({ ...d, ...v })); };
  const 选中 = 可退.find((r) => r.paymentId === 稿值.paymentId);
  const 付足币 = (选中 ? [选中] : 可退).map((r) => r.currency).find((c) => 合同付足?.[c]);
  /** 成了、新样子出来才收框；没成：原话摆在按的地方、填的不动。两样都刷新数据 */
  const 登记 = async () => {
    set忙(true);
    set错(null);
    try {
      const 交 = { paymentId: 选中!.paymentId, amount: 稿值.amount, currency: 选中!.currency, reason: 稿值.reason, contractChangeId: 稿值.contractChangeId };
      const r = await 问同款退款再记(问后果, (照记) => 发起退款Action(projectId, 照记 ? { ...交, 照记 } : 交));
      if (!r) set错(没登记话);
      else if (r.ok) { 稿.存好了(); set成了(true); } else set错(r.error ?? 没说原因);
      刷新();
    } catch (e) {
      set错(给人看的错(e, 没说原因, "保存"));
    } finally {
      set忙(false);
    }
  };
  return (
    <div className="fin-ask-form" data-testid="refund-form">
      {稿.提示}
      {付足币 && <div className="stg-line muted">{付足话(合同付足![付足币], 付足币)}，确定要退再登记</div>}
      <Select aria-label="退哪笔到账" placeholder="退哪笔到账" className="fin-wide" value={稿值.paymentId ?? undefined} onChange={(v: string) => 改({ paymentId: v })}
        options={可退.map((r) => ({ value: r.paymentId, label: `可退 ${金额(r.max, r.currency)} · ${r.到账日} 到账 ${金额(r.到账额, r.currency)}${r.转抵 ? " 里转抵过来的" : ""}${r.付款方 ? ` · ${r.付款方}` : ""}` }))} />
      <AmountInput 原因在格下 aria-label="退款金额" placeholder="退款金额" min={0} precision={2} className="fin-wide" currency={选中?.currency} value={稿值.amount} onChange={(v) => 改({ amount: v })} />
      <Input aria-label="退款原因" placeholder="退款原因" maxLength={200} value={稿值.reason} onChange={(e) => 改({ reason: e.target.value })} />
      {变更们.length > 0 && (
        <Select aria-label="关联合同变更" placeholder="关联合同变更" allowClear className="fin-wide" value={稿值.contractChangeId ?? undefined}
          onChange={(v?: string) => 改({ contractChangeId: v ?? null })} options={变更们.map((c) => ({ value: c.id, label: c.名 }))} />
      )}
      <div className="rf-acts">
        <Button onClick={() => { 稿.丢掉(); 关(); }}>返回</Button>
        <Button type="primary" loading={忙} disabled={!选中 || 金额认不出(稿值.amount) || !稿值.amount || !稿值.reason.trim()} onClick={登记}>登记退款</Button>
      </div>
      {错 && <div role="alert" className="fin-err">{错}</div>}
      {后果框}
    </div>
  );
}

/** 看别人视角时收起写入钮，看的内容不变 */
export default 看别人时收(RefundForm, { 可退: [] });
