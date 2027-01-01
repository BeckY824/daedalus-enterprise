"use client";
/** 项目页「开票申请」卡（T-1056）：改开票状态、负责人提交和撤回申请。财务处理列表另做；能不能点只认服务端给的旗 */
import { 看别人时收 } from "@/components/ViewAsContext";
import { useState } from "react";
import { AutoComplete, Button, Card, Input, InputNumber, Segmented, Select } from "antd";
import { useBusyRefresh } from "@/lib/busy-refresh";
import SaveButton from "@/components/SaveButton";
import { 给人看的错 } from "@/lib/action-error";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import { useFormDraft } from "@/components/FormDraft";
import { 币种选项, 金额 } from "@/lib/currency";
import { useLinkFocus, 指着 } from "@/lib/link-focus";
import { 开票申请落点 } from "@/lib/biz-core/proof-card";
import { 开票意向们 } from "@/lib/project/finance-board/states";
import type { 开票卡数据 } from "@/packs/finance/lib/board/invoice-ask-db";
import { 存开票意向Action, 提开票申请Action, 撤回开票申请Action } from "@/packs/finance/ui/projects/id/finance/invoice-ask-actions";

type 草稿 = { title: string; taxNo: string; billingInfo: string; invoiceKind: string; taxRate: number | null; amount: number | null; currency: string; note: string; payerName: string };
const 空草: 草稿 = { title: "", taxNo: "", billingInfo: "", invoiceKind: "普票", taxRate: null, amount: null, currency: "", note: "", payerName: "" };

function InvoiceAskCard({ projectId, 数据 }: { projectId: string; 数据: 开票卡数据 }) {
  useLinkFocus(开票申请落点, projectId, (u) => 指着(u, 开票申请落点)); // 「申请被退回」的消息点进来
  // 忙 = 点的那个意向或那条申请：新样子没回来前先照点的显示、不让再点（页面刚打开时刷新要几秒）
  const [忙, set忙, 刷新] = useBusyRefresh("");
  const [草, set草] = useState<草稿 | null>(null);
  const [错, set错] = useState<string | null>(null);
  // 没存上要退回原来那格：Segmented 正滑到一半又改回去，会三格都不显示选中，换个 key 重画
  const [退回次, set退回次] = useState(0);
  // 提交 / 撤回已存上、新数据还没回来（刷新慢或没刷成）：一直写「已提交 / 已撤回」不让再点；申请们一变就作废（T-1560）
  const 签 = 数据.申请们.map((x) => `${x.id}:${x.status}`).join("|");
  const [办完, set办完] = useState<{ 处: string; 签: string } | null>(null);
  const 等新 = 办完?.签 === 签 ? 办完.处 : null;
  const 稿 = useFormDraft({ 键: `开票申请:${projectId}`, 开: !!草, 值: 草 ?? 空草, 带回: (v) => set草((d) => d && { ...d, ...v }) });
  const 收 = async (r: { ok: boolean; error?: string }) => {
    set错(r.ok ? null : r.error ?? null);
    if (r.ok) 刷新(); else set退回次((n) => n + 1);
    return r;
  };
  const 办 = async (处: string, fn: () => Promise<{ ok: boolean; error?: string }>) => {
    set忙(处);
    try { await 收(await fn()); } catch (e) { set错(给人看的错(e, "没有保存成功", "保存")); set退回次((n) => n + 1); } finally { set忙(""); }
  };
  const 开表 = () => {
    const 上 = 数据.抬头们[0];
    set错(null);
    // 最近一条是退回的、自己撤回的：重提时原样带回，改要改的就行（T-1513、T-1618）
    const 退 = 数据.申请们[0] && ["已退回", "已撤回"].includes(数据.申请们[0].status) ? 数据.申请们[0] : null;
    if (退) return set草({ title: 退.title, taxNo: 退.taxNo ?? "", billingInfo: 退.billingInfo ?? "", invoiceKind: 退.invoiceKind, taxRate: 退.taxRate, amount: 退.amount, currency: 退.currency, note: 退.note ?? "", payerName: 退.payerName ?? "" });
    set草({ title: 上?.name ?? "", taxNo: 上?.taxNo ?? "", billingInfo: 上?.billingInfo ?? "", invoiceKind: 上?.invoiceKind ?? "普票", taxRate: 上?.taxRate ?? null, amount: null, currency: 数据.默认币, note: "", payerName: "" });
  };
  const 改 = (补: Partial<草稿>) => { set错(null); set草((d) => d && { ...d, ...补 }); };
  const 选抬头 = (name: string) => {
    const 记 = 数据.抬头们.find((x) => x.name === name);
    改({ title: name, ...(记 ? { taxNo: 记.taxNo ?? "", billingInfo: 记.billingInfo ?? "", invoiceKind: 记.invoiceKind ?? "普票", taxRate: 记.taxRate } : {}) });
  };
  return (
    <Card id={开票申请落点} size="small" title="开票申请" data-testid="invoice-ask-card">
      <Segmented key={退回次} aria-label="开票状态" disabled={!数据.能改意向 || !!忙} value={开票意向们.find((x) => x === 忙) ?? 数据.意向} options={[...开票意向们]} onChange={(v) => void 办(String(v), () => 存开票意向Action(projectId, String(v)))} />
      {数据.外贸 && 数据.意向 === "还没定" && <div className="muted">外贸以 PI 为准，结清不查开票；要开票就选要票</div>}
      {数据.没合同 && <div className="muted">这一单还没有合同金额</div>}
      {数据.取消后看票 && <div role="status" className="muted">订单已取消，核完看要不要作废或开红字</div>}
      {数据.申请们.map((x) => (
        <div key={x.id} data-testid="invoice-ask-row">
          <b>{x.票已作废 ? "票已作废" : x.status}</b> {x.title} · {x.invoiceKind}{x.taxRate != null ? ` ${x.taxRate}%` : ""} · {金额(x.amount, x.currency)}
          {x.payerName && <div className="muted">付款方：{x.payerName}</div>}
          {x.票已作废 && 数据.申请们.some((o) => o.status === "待开") && <div className="muted">已有新申请在途</div>}
          {x.提醒.length > 0 && <span className="muted">（{x.提醒.join("、")}）</span>}
          {x.returnReason && <div className="muted">退回原因：{x.returnReason}</div>}
          {x.status === "待开" && 数据.能撤 && <Button type="link" size="small" loading={忙 === x.id && 等新 !== x.id} disabled={!!等新} onClick={() => void 办(x.id, async () => { const r = await 撤回开票申请Action(projectId, x.id); if (r.ok) set办完({ 处: x.id, 签 }); return r; })}>{等新 === x.id ? "已撤回" : "撤回"}</Button>}
        </div>
      ))}
      {等新 === "提交" && <div role="status" data-testid="invoice-ask-sent">已提交</div>}
      {数据.能提 && !草 && !等新 && <div><Button onClick={开表}>申请开票</Button></div>}
      {数据.能提 && 草 && (
        <div className="fin-ask-form" data-testid="invoice-ask-form">
          {稿.提示}
          <AutoComplete aria-label="开票抬头" placeholder="开票抬头（必填）" value={草.title} options={数据.抬头们.map((x) => ({ value: x.name }))} onChange={选抬头} />
          <Input aria-label="税号" placeholder={草.invoiceKind === "专票" ? "税号（必填）" : "税号"} value={草.taxNo} onChange={(e) => 改({ taxNo: e.target.value })} />
          <Input aria-label="开票资料" placeholder="地址电话、开户行和账号" value={草.billingInfo} onChange={(e) => 改({ billingInfo: e.target.value })} />
          <Segmented aria-label="票种" options={["普票", "专票"]} value={草.invoiceKind} onChange={(v) => 改({ invoiceKind: String(v) })} />
          <InputNumber aria-label="税点" placeholder="税点" addonAfter="%" min={0} max={99} value={草.taxRate} onChange={(v) => 改({ taxRate: typeof v === "number" ? v : null })} />
          <Select aria-label="币种" showSearch optionFilterProp="label" value={草.currency} options={币种选项()} onChange={(v: string) => 改({ currency: v })} />
          <AmountInput 原因在格下 aria-label="开票金额" placeholder="开票金额（必填）" min={0.01} precision={2} className="fin-wide" currency={草.currency} value={草.amount} onChange={(v) => 改({ amount: v })} />
          {数据.还能开 && (
            <div className="muted" role="status" data-testid="invoice-ask-room">
              {草.currency === 数据.还能开.币种 && (草.amount ?? 0) > 数据.还能开.数 ? `超过还能开的 ${金额(数据.还能开.数, 数据.还能开.币种)}，仍可提交` : `合同还能开 ${金额(数据.还能开.数, 数据.还能开.币种)}`}
            </div>
          )}
          <AutoComplete aria-label="第三方付款方" placeholder="第三方付款方（别人代付才填）" value={草.payerName} options={数据.付款方们.map((x) => ({ value: x }))} onChange={(v: string) => 改({ payerName: v })} />
          <Input.TextArea aria-label="备注" placeholder="备注" autoSize value={草.note} onChange={(e) => 改({ note: e.target.value })} />
          <div>
            <SaveButton disabled={金额认不出(草.amount)} 做={async () => { const r = await 收(await 提开票申请Action(projectId, 草)); if (r.ok) { 稿.存好了(); set办完({ 处: "提交", 签 }); set草(null); } return r; }} 已保存="已提交">提交</SaveButton>
            <Button onClick={() => { 稿.丢掉(); set草(null); set错(null); }}>取消</Button>
          </div>
        </div>
      )}
      {错 && <div role="alert" className="fin-err">{错}</div>}
    </Card>
  );
}

/** 看别人视角时收起写入钮，看的内容不变 */
export default 看别人时收(InvoiceAskCard, ({ 数据 }) => ({ 数据: { ...数据, 能改意向: false, 能撤: false, 能提: false } }));
