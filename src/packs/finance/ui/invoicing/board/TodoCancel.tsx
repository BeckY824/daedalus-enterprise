"use client";
/** 待办面板里的「确认取消」（T-1283）：填留下金额，空着 = 没约定，填 0 要再点一次；和项目页退款卡同一个动作 */
import { useState } from "react";
import { Button } from "antd";
import { useViewAs } from "@/components/ViewAsContext";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import { useFormDraft } from "@/components/FormDraft";
import { 确认取消Action } from "@/packs/finance/ui/projects/id/finance/refund-actions";
import { 确认平台单取消Action } from "@/packs/finance/ui/projects/id/finance/platform-actions";

export type 办取消 = (动: () => Promise<{ ok: boolean; error?: string }>) => Promise<{ ok: boolean }>;

export default function TodoCancel({ projectId, 平台单, 币, 忙, 办 }: { projectId: string; 平台单?: boolean; 币: string; 忙: boolean; 办: 办取消 }) {
  const 视图中 = useViewAs();
  const [额, set额] = useState<number | null>(null);
  const [清问, set清问] = useState(false);
  const 稿 = useFormDraft({ 键: `财务待办取消:${projectId}`, 值: { 额 }, 带回: (v) => set额(v.额 ?? null) });
  const 交 = async () => {
    if (额 === 0 && !清问) return set清问(true);
    const x = { keep: 额, ...(额 === 0 && { 清掉: true }) };
    const r = await 办(() => (平台单 ? 确认平台单取消Action(projectId, { ...x, currency: 币 }) : 确认取消Action(projectId, x)));
    if (r.ok) 稿.存好了();
  };
  if (视图中) return null;
  return (
    <section className="ftd-dr-to wmod" aria-label="留下金额">
      <div className="ftd-dr-head"><h3>留下金额</h3></div>
      <div className="fin-ask-form" data-testid="ftd-cancel">
        {稿.提示}
        <AmountInput 原因在格下 aria-label="留下金额（没约定就空着）" placeholder="留下金额（没约定就空着）" min={0} precision={2} className="fin-wide" currency={币} value={额} onChange={(v) => { set清问(false); set额(v); }} />
        <div className="muted">确认后这单应收只按留下的金额算；项目改回进行中就恢复</div>
        {清问 && <div role="status">这单一分不留，再点一次</div>}
        <Button type="primary" loading={忙} disabled={忙 || 金额认不出(额)} onClick={(e) => { if (e.detail <= 1) void 交(); }}>确认取消</Button>
      </div>
    </section>
  );
}
