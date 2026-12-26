"use client";
/** 项目页「发货」卡（T-1056）：负责人申请、撤回、签收，财务放行、退回。按钮显不显只认服务端读法回的「能」 */
import { useViewAs } from "@/components/ViewAsContext";
import { useState } from "react";
import Link from "next/link";
import { LinkPending } from "@/components/NavProgress";
import { useRouter } from "next/navigation";
import { Button, Card, Input, Segmented } from "antd";
import { useFormDraft } from "@/components/FormDraft";
import { 给人看的错 } from "@/lib/action-error";
import { 没说原因 } from "@/lib/confirm-result";
import { 金额 } from "@/lib/currency";
import { 发货卡落点 } from "@/lib/project/finance-board/states";
import { useLinkFocus, 指着 } from "@/lib/link-focus";
import type { 发货卡数据, 发货行 } from "@/lib/project/finance-board/shipment-card";
import ShipRelease from "./ShipRelease";
import {
  只存货动作, 需要发货动作, 改发货申请动作, 再提发货动作, 撤回发货动作, 取消发货动作, 请代办动作, 填自提时间动作, 签收动作, 开通前已发货动作, 退回开通前已发货动作,
} from "./shipment-actions";

type 回 = { ok: boolean; error?: string; 提示?: string; 还差?: string[] };
type 原因动 = "撤回" | "取消" | "退回";
type 框 = { k: "申请"; 改: boolean } | { k: "存货" } | { k: "原因"; 动: 原因动 } | { k: "自提" } | { k: "开通前" };
const 空申请 = { expectedDay: "", method: "叫车", address: "", receiverName: "", receiverPhone: "", content: "" };

export default function ShipmentCard({ projectId, 数据 }: { projectId: string; 数据: 发货卡数据 }) {
  const router = useRouter();
  const 看 = useViewAs();
  const { 能 } = 数据;
  const 当 = 数据.单们.find((x) => x.id === 数据.当前) ?? null;
  // 提醒点进来（#project-shipment / ?card=）：卡是后下载的，画出来再滚过去；同一条再点也滚
  useLinkFocus(发货卡落点, projectId, (u) => 指着(u, 发货卡落点));
  const [框, set框] = useState<框 | null>(null);
  const [错, set错] = useState<string | null>(null);
  const [话, set话] = useState<string | null>(null);
  const [忙, set忙] = useState(false);
  const [申, set申] = useState(空申请);
  const [因, set因] = useState("");
  const [提, set提] = useState({ pickupAt: "", note: "" });
  const [日, set日] = useState("");
  const 申稿 = useFormDraft({ 键: `发货申请:${projectId}`, 开: 框?.k === "申请" || 框?.k === "存货", 值: 申, 带回: (v) => set申((d) => ({ ...d, ...v })) });
  const 因稿 = useFormDraft({ 键: 框?.k === "原因" ? `发货${框.动}:${projectId}` : null, 开: 框?.k === "原因", 值: { 因 }, 带回: (v) => set因(v.因 ?? "") });
  const 提稿 = useFormDraft({ 键: `发货自提:${projectId}`, 开: 框?.k === "自提", 值: 提, 带回: (v) => set提((d) => ({ ...d, ...v })) });

  const 开 = (x: 框 | null) => { set错(null); set话(null); set框(x); };
  /** 成了才收框；没成：原话摆出来、填的不动。两样都刷新数据 */
  const 办 = async (fn: () => Promise<回>, 存好?: () => void) => {
    set忙(true);
    set错(null);
    set话(null);
    try {
      const r = await fn();
      if (r.ok) {
        存好?.();
        set框(null);
        set话(r.提示 ?? (r.还差?.length ? `进程没往下走，还差：${r.还差.join("、")}` : null));
      } else set错(r.error ?? 没说原因);
      router.refresh();
    } catch (e) {
      set错(给人看的错(e, 没说原因, "保存"));
    } finally {
      set忙(false);
    }
  };

  const 开申请 = (改: boolean, 只货 = false) => {
    const x = 当 && (改 || (当.status !== "已签收" && 当.status !== "已取消")) ? 当 : null;
    set申(x ? { expectedDay: x.expectedDay ?? "", method: x.method ?? "叫车", address: x.address ?? "", receiverName: x.receiverName ?? "", receiverPhone: x.receiverPhone ?? "", content: x.content ?? "" } : 空申请);
    开(只货 ? { k: "存货" } : { k: "申请", 改 });
  };
  const 改申 = (补: Partial<typeof 空申请>) => { set错(null); set申((d) => ({ ...d, ...补 })); };
  const 交申请 = (改: boolean) => 办(() => (改 && 当 ? 改发货申请动作(projectId, 当.id, 申) : 需要发货动作(projectId, 申)), 申稿.存好了);
  const 交原因 = (动: 原因动) => 办(
    () => (动 === "退回" ? 退回开通前已发货动作(projectId, 因) : (动 === "撤回" ? 撤回发货动作 : 取消发货动作)(projectId, 当!.id, 因)),
    () => { 因稿.存好了(); set因(""); },
  );
  const 钮 = (字: string, onClick: () => void, 主?: boolean) => <Button size="small" type={主 ? "primary" : "default"} disabled={忙} onClick={onClick}>{字}</Button>;
  const 取消钮 = (丢?: () => void) => <Button size="small" onClick={() => { 丢?.(); 开(null); }}>不填了</Button>;

  return (
    <Card id={发货卡落点} size="small" title="发货" data-testid="shipment-card">
      {数据.开通前 && (
        <div className="ship-acts">
          <span>开通前已发货（历史补录） · {数据.开通前.day ?? "—"}</span>
          {!看 && 能.退回 && 钮("退回", () => 开({ k: "原因", 动: "退回" }))}
        </div>
      )}
      {数据.单们.map((x) => (x.id === 当?.id ? <当前单 key={x.id} x={x} /> : (
        <div key={x.id} className="muted ship-line">第 {x.seq} 批 · {x.status} · {x.content || "—"}</div>
      )))}

      {!看 && <div className="ship-acts">
        {能.存货 && 钮("先存货物", () => 开申请(false, true))}
        {能.提 && 钮("需要发货", () => 开申请(false), true)}
        {能.改 && 钮("改", () => 开申请(true))}
        {能.再提 && 当 && 钮("再提", () => void 办(() => 再提发货动作(projectId, 当.id)))}
        {能.填自提时间 && 钮("填到车时间", () => { set提({ pickupAt: 当?.pickupAt?.replace(" ", "T") ?? "", note: 当?.arrangeNote ?? "" }); 开({ k: "自提" }); })}
        {能.签收 && 当 && 钮("已签收", () => void 办(() => 签收动作(projectId, 当.id)), true)}
        {能.撤回 && 钮("撤回", () => 开({ k: "原因", 动: "撤回" }))}
        {能.取消 && 钮("取消发货", () => 开({ k: "原因", 动: "取消" }))}
        {数据.先取消才能标 && <span className="muted">要标开通前已发货，先取消这张</span>}
        {能.请代办 && 当 && 钮(当.status === "待放行" ? "财务不在，请系统管理员代办" : "请系统管理员代办", () => void 办(() => 请代办动作(projectId, 当.id)))}
        {能.标开通前 && 钮("开通前已发货", () => 开({ k: "开通前" }))}
        {能.标开通前 && <Link href="/projects/pre-shipped">多个老单一起点<LinkPending /></Link>}
      </div>}

      {框?.k === "申请" && (
        <div className="fin-ask-form" data-testid="shipment-form">
          {申稿.提示}
          <label className="fin-date">预计发货日<Input type="date" value={申.expectedDay} onChange={(e) => 改申({ expectedDay: e.target.value })} /></label>
          <Segmented aria-label="提货方式" options={["自提", "叫车"]} value={申.method} onChange={(v) => 改申({ method: String(v) })} />
          <Input.TextArea aria-label="发什么、多少" placeholder="发什么、多少" maxLength={500} autoSize value={申.content} onChange={(e) => 改申({ content: e.target.value })} />
          <Input aria-label="收货地址" placeholder={申.method === "叫车" ? "收货地址（必填）" : "收货地址"} maxLength={200} value={申.address} onChange={(e) => 改申({ address: e.target.value })} />
          <Input aria-label="收货人" placeholder="收货人" maxLength={30} value={申.receiverName} onChange={(e) => 改申({ receiverName: e.target.value })} />
          <Input aria-label="收货电话" placeholder="电话" maxLength={30} value={申.receiverPhone} onChange={(e) => 改申({ receiverPhone: e.target.value })} />
          <div className="ship-acts">
            <Button size="small" type="primary" loading={忙} onClick={() => void 交申请(框.改)}>{框.改 ? "保存" : "提交"}</Button>
            {取消钮(申稿.丢掉)}
          </div>
        </div>
      )}
      {框?.k === "存货" && (
        <div className="fin-ask-form" data-testid="shipment-goods-form">
          {申稿.提示}
          <Input.TextArea aria-label="发什么、多少" placeholder="发什么、多少" maxLength={500} autoSize value={申.content} onChange={(e) => 改申({ content: e.target.value })} />
          <Input aria-label="收货地址" placeholder="收货地址" maxLength={200} value={申.address} onChange={(e) => 改申({ address: e.target.value })} />
          <div className="ship-acts">
            <Button size="small" type="primary" loading={忙} onClick={() => void 办(() => 只存货动作(projectId, { content: 申.content, address: 申.address }), 申稿.存好了)}>保存</Button>
            {取消钮(申稿.丢掉)}
          </div>
        </div>
      )}
      {框?.k === "原因" && (
        <div className="fin-ask-form" data-testid="shipment-reason">
          {因稿.提示}
          <Input.TextArea aria-label={`${框.动}原因`} placeholder={`${框.动}原因`} maxLength={200} autoSize={{ minRows: 2, maxRows: 5 }} value={因} onChange={(e) => { set错(null); set因(e.target.value); }} />
          <div className="ship-acts">
            <Button size="small" type="primary" loading={忙} disabled={!因.trim()} onClick={() => void 交原因(框.动)}>确认{框.动}</Button>
            {取消钮(因稿.丢掉)}
          </div>
        </div>
      )}
      {框?.k === "自提" && 当 && (
        <div className="fin-ask-form">
          {提稿.提示}
          <Input type="datetime-local" aria-label="到车时间" value={提.pickupAt} onChange={(e) => set提((d) => ({ ...d, pickupAt: e.target.value }))} />
          <Input aria-label="自提备注" placeholder="备注" maxLength={200} value={提.note} onChange={(e) => set提((d) => ({ ...d, note: e.target.value }))} />
          <div className="ship-acts">
            <Button size="small" type="primary" loading={忙} onClick={() => void 办(() => 填自提时间动作(projectId, 当.id, 提), 提稿.存好了)}>保存</Button>
            {取消钮(提稿.丢掉)}
          </div>
        </div>
      )}
      {框?.k === "开通前" && (
        <div className="fin-ask-form">
          <label className="fin-date">发货日期（可不填）<Input type="date" value={日} onChange={(e) => set日(e.target.value)} /></label>
          <div className="ship-acts">
            <Button size="small" type="primary" loading={忙} onClick={() => void 办(() => 开通前已发货动作(projectId, 日 || undefined))}>确认开通前已发货</Button>
            {取消钮()}
          </div>
        </div>
      )}

      {能.放行 && 当 && <ShipRelease key={当.id} projectId={projectId} 单={当} 数={数据.摆数} 追款人们={数据.追款人们} 默认追款人={数据.默认追款人} 默认币={数据.默认币} onError={set错} />}
      {话 && <div role="status" className="muted">{话}</div>}
      {错 && <div role="alert" className="fin-err">{错}</div>}
    </Card>
  );
}

function 当前单({ x }: { x: 发货行 }) {
  const 行 = (字: string, 淡?: boolean, 换行?: boolean) => <div className={`ship-line${淡 ? " muted" : ""}${换行 ? " ship-wrap" : ""}`}>{字}</div>;
  return (
    <div data-testid="shipment-current">
      <div className="ship-line ship-head"><b>{x.status}</b> · 第 {x.seq} 批 · {x.method ?? "—"} · <span className="ship-day">预计 {x.expectedDay ?? "—"}</span>{x.已请代办 ? " · 已请代办" : ""}</div>
      {行(`发货：${x.content || "—"}`)}
      {行(`收货：${[x.receiverName, x.receiverPhone, x.address].filter(Boolean).join(" · ") || "—"}`)}
      {(x.pickupAt || x.trackingNo) && 行(`到车：${x.pickupAt ?? "—"} · 单号：${x.trackingNo ?? "—"}${x.arrangeNote ? ` · ${x.arrangeNote}` : ""}`, false, true)}
      {x.shippedDay && <div className="ship-line ship-wrap muted"><span className="ship-day">发出：{x.shippedDay}</span>{x.signedDay && <> · <span className="ship-day">签收：{x.signedDay}</span></>}</div>}
      {x.verdict === "不同意" && 行(`财务没同意：${x.verdictReason ?? "—"}`)}
      {x.verdict === "先发" && x.owedAmount !== null && 行(`款没到先发：欠 ${金额(x.owedAmount, x.owedCurrency ?? "CNY")} · ${x.promisedDay ?? "—"} 付 · ${x.追款人 ?? "—"} 追`)}
      {x.status === "已取消" && x.cancelReason && 行(`取消原因：${x.cancelReason}`, true)}
      {x.status === "已备好" && x.withdrawReason && 行(`撤回原因：${x.withdrawReason}`, true)}
    </div>
  );
}
