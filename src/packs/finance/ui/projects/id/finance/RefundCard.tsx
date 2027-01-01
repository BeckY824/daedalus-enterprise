"use client";
/** 项目页「退款」卡（T-1056）：登记、确认、退回、作废、撤回、撤销确认，和普通单的「确认取消」。按钮显不显只认服务端读法回的标志 */
import { useViewAs } from "@/components/ViewAsContext";
import { useState } from "react";
import { useBusyRefresh } from "@/lib/busy-refresh";
import { Button, Card, Input, Select } from "antd";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import { useFormDraft } from "@/components/FormDraft";
import { 给人看的错 } from "@/lib/action-error";
import { 没说原因 } from "@/lib/confirm-result";
import { 金额 } from "@/lib/currency";
import type { 退款卡数据, 退款条 } from "@/packs/finance/lib/board/refund-card";
import { 发票卡落点, 退款卡落点 } from "@/lib/biz-core/proof-card";
import { 定位到模块 } from "@/app/(app)/projects/[id]/locate-block";
import { useLinkFocus, 指着 } from "@/lib/link-focus";
import RefundForm from "@/packs/finance/ui/projects/id/finance/RefundForm";
import { 付足话 } from "@/packs/finance/ui/projects/id/finance/contract-paid-words";
import { 确认退款, 作废退款单, 撤销退款确认, 退回退款Action, 撤回退款Action, 确认取消Action, 改留下金额Action } from "@/packs/finance/ui/projects/id/finance/refund-actions";
import ApproveNote from "@/components/ApproveNote";

type 回 = { ok: boolean; error?: string };
type 框 = { 类: "登记" } | { 类: "取消" } | { 类: "退回" | "作废" | "撤销"; id: string };
type 稿值型 = { amount: number | null; reason: string };
const 空稿: 稿值型 = { amount: null, reason: "" };
const 原因框名 = { 退回: "退回原因", 作废: "作废原因", 撤销: "撤销原因" } as const;
const 状态话: Record<string, string> = { 待确认: "等财务确认", 已确认: "已确认", 已退回: "已退回", 已撤回: "已撤回" };

export default function RefundCard({ projectId, 数据 }: { projectId: string; 数据: 退款卡数据 }) {
  const 看 = useViewAs();
  useLinkFocus(退款卡落点, projectId, (u) => 指着(u, 退款卡落点)); // 财务待办「打开」
  const [框, set框] = useState<框 | null>(null);
  const [附言, set附言] = useState<Record<string, string>>({});
  const [稿值, set稿值] = useState<稿值型>(空稿);
  // 打开框时看到的留下金额定住，别人改过就被服务端拒
  const [看到, set看到] = useState<number | null>(null);
  const [清问, set清问] = useState(false);
  const [错, set错] = useState<{ 处: string; 话: string } | null>(null);
  const [忙, set忙, 刷新] = useBusyRefresh<string | null>(null);
  // 登记框的草稿在 RefundForm 里
  const 键 = !框 ? null : "id" in 框 ? `退款${框.类}:${框.id}` : 框.类 === "取消" ? `订单取消:${projectId}:${看到}` : null;
  const 稿 = useFormDraft({ 键, 开: !!键, 值: 稿值, 带回: (v) => set稿值((d) => ({ ...d, ...v })) });
  const 取消 = 数据.取消;

  const 开 = (k: 框) => {
    set错(null);
    set清问(false);
    set看到(取消?.留下 ?? null);
    set稿值(k.类 === "取消" ? { ...空稿, amount: 取消?.留下 ?? null } : 空稿);
    set框(k);
  };
  const 收 = () => { 稿.丢掉(); set框(null); set错(null); };
  /** 成了才收框；没成：原话摆在按的地方、填的不动。两样都刷新数据 */
  const 办 = async (处: string, fn: () => Promise<回>, 成了?: () => void) => {
    set忙(处);
    set错(null);
    try {
      const r = await fn();
      if (r.ok) 成了?.(); else set错({ 处, 话: r.error ?? 没说原因 });
      刷新();
    } catch (e) {
      set错({ 处, 话: 给人看的错(e, 没说原因, "保存") });
    } finally {
      set忙(null);
    }
  };
  const 交了 = () => { 稿.存好了(); set框(null); };
  const 错行 = (处: string) => 错?.处 === 处 && <div role="alert" className="fin-err">{错.话}</div>;
  const 改 = (v: Partial<稿值型>) => { set错(null); set清问(false); set稿值((d) => ({ ...d, ...v })); };

  const 交取消 = () => {
    if (!取消) return;
    const amount = 稿值.amount;
    // 本来没约定、空着保存 = 没改
    if (!取消.能确认 && amount == null && 看到 == null) return 收();
    if (取消.能改 && amount == null && 看到 != null && !清问) return set清问(true);
    const 明说 = 清问 || amount === 0 ? { 清掉: true } : {};
    if (amount === 0 && !清问) return set清问(true);
    return 办("取消", () => (取消.能确认 ? 确认取消Action(projectId, { keep: amount, ...明说 }) : 改留下金额Action(projectId, { keep: amount, ...明说, 看到留下: 看到 })), 交了);
  };
  const 交原因 = (k: "退回" | "作废" | "撤销", id: string) =>
    办(id, () => (k === "退回" ? 退回退款Action : k === "作废" ? 作废退款单 : 撤销退款确认)(id, 稿值.reason), 交了);

  const 单行 = (r: 退款条) => (
    <div key={r.id} className="rf-item" data-testid="refund-item">
      <div className="rf-line">{金额(r.amount, r.currency)} · {r.kind} · {r.status === "已撤回" && r.returnReason ? "已作废" : 状态话[r.status] ?? r.status}</div>
      <div className="rf-line muted" data-tip={r.reason ?? undefined}>{r.到账日 ? `${r.到账日} 到账 · ` : ""}{r.reason || "—"}</div>
      {r.returnReason && (r.status === "已退回" || r.status === "已撤回") && <div className="rf-line muted" data-tip={r.returnReason}>{r.status === "已退回" ? "退回原因" : "作废原因"}：{r.returnReason}</div>}
      {框 && "id" in 框 && 框.id === r.id ? (
        <div className="fin-ask-form" data-testid="refund-form">
          {稿.提示}
          <Input aria-label={原因框名[框.类]} placeholder={原因框名[框.类]} maxLength={200} value={稿值.reason} onChange={(e) => 改({ reason: e.target.value })} />
          <div className="rf-acts">
            <Button onClick={收}>返回</Button>
            <Button type="primary" loading={忙 === r.id} disabled={!稿值.reason.trim()} onClick={() => 交原因(框.类, r.id)}>{框.类 === "撤销" ? "撤销确认" : 框.类}</Button>
          </div>
        </div>
      ) : (
        !看 && (r.能确认 || r.能撤回 || r.能撤销) && (
          <div className="rf-acts">
            {r.能退回 && <Button size="small" onClick={() => 开({ 类: "退回", id: r.id })}>退回</Button>}
            {r.能作废 && <Button size="small" onClick={() => 开({ 类: "作废", id: r.id })}>作废</Button>}
            {r.能撤回 && <Button size="small" type="link" loading={忙 === r.id} onClick={() => 办(r.id, () => 撤回退款Action(r.id))}>撤回</Button>}
            {r.能撤销 && <Button size="small" onClick={() => 开({ 类: "撤销", id: r.id })}>撤销确认</Button>}
            {r.能确认 && <ApproveNote 值={附言[r.id] ?? ""} 改={(v) => set附言((a) => ({ ...a, [r.id]: v }))} 忙={忙 === r.id} />}
            {r.能确认 && <Button size="small" type="primary" loading={忙 === r.id} onClick={() => 办(r.id, () => 确认退款(r.id, undefined, 附言[r.id]))}>确认退款 {金额(r.amount, r.currency)}</Button>}
          </div>
        )
      )}
      {错行(r.id)}
    </div>
  );

  return (
    <Card id={退款卡落点} size="small" title="退款" data-testid="refund-card">
      {取消 && (
        <div className="rf-item" data-testid="refund-cancel">
          <div className="rf-line">{取消.已核 ? `${取消.丢单 ? "项目已丢单" : "订单已取消"} · ${取消.留下 == null ? "没约定留下金额" : 取消.留下 === 0 ? "约定一分不留" : `留下 ${金额(取消.留下, 取消.币)}`}` : 取消.丢单 ? "项目已丢单 · 待核" : "待核取消"}</div>
          {取消.票 && (
            <div data-testid="refund-cancel-invoice">
              有 {取消.票.张} 张发票没作废，金额超过留下的钱，请财务作废或开红字
              {取消.票.能去 && <Button type="link" size="small" className="pi-jump" aria-label="去发票卡" onClick={() => 定位到模块(发票卡落点)}>发票卡</Button>}
            </div>
          )}
          {框?.类 === "取消" ? (
            <div className="fin-ask-form" data-testid="refund-form">
              {稿.提示}
              <AmountInput 原因在格下 aria-label="留下金额（没约定就空着）" placeholder="留下金额（没约定就空着）" min={0} precision={2} className="fin-wide" currency={取消.币} value={稿值.amount} onChange={(v) => 改({ amount: v })} />
              {取消.能确认 && <div className="muted">确认后这单应收只按留下的金额算；项目改回进行中就恢复</div>}
              {清问 && <div role="status">{稿值.amount == null ? "清掉后就是没约定留下金额，再点一次" : "这单一分不留，再点一次"}</div>}
              <div className="rf-acts">
                <Button onClick={收}>返回</Button>
                <Button type="primary" loading={忙 === "取消"} disabled={金额认不出(稿值.amount)} onClick={交取消}>{取消.能确认 ? "确认取消" : "保存"}</Button>
              </div>
            </div>
          ) : (
            !看 && (取消.能确认 || 取消.能改) && (
              <div className="rf-acts">
                <Button size="small" type={取消.能确认 ? "primary" : "default"} onClick={() => 开({ 类: "取消" })}>{取消.能确认 ? "确认取消" : "改留下金额"}</Button>
              </div>
            )
          )}
          {错行("取消")}
        </div>
      )}
      {数据.退款们.map(单行)}
      {!取消 && !数据.退款们.length && !(数据.能登记 && 数据.可退.length) && <div className="muted">—</div>}
      {数据.能登记 && 数据.可退.length > 0 && 框?.类 !== "登记" && Object.entries(数据.合同付足 ?? {}).map(([币, x]) => <div className="muted rf-line" key={币}>{付足话(x, 币)}</div>)}
      {数据.能登记 && !数据.缺 && !数据.可退.length && !数据.退款们.length && <div className="muted rf-line">现在没有多收，不用退</div>}
      {数据.能登记 && 数据.缺 && <div className="muted rf-line" data-tip={数据.缺}>{数据.缺}</div>}
      {框?.类 === "登记" ? <RefundForm projectId={projectId} 可退={数据.可退} 合同付足={数据.合同付足} 变更们={数据.变更们} 草稿键={`退款登记:${projectId}`} 关={() => set框(null)} />
        : !看 && 数据.能登记 && 数据.可退.length > 0 && <div className="rf-acts"><Button size="small" onClick={() => 开({ 类: "登记" })}>登记退款</Button></div>}
    </Card>
  );
}
