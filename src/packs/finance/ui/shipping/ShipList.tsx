"use client";
/** 生产管理、发运的发货待办（T-1056）。只摆服务端给岗位的那几格；能办什么按服务端给的 备 / 运 两个标志 */
import { 收件串 } from "@/packs/finance/lib/board/receiver-key";
import { useViewAs } from "@/components/ViewAsContext";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { 连着才刷新 } from "@/lib/refresh-online";
import { Button, Input, Select, Tooltip } from "antd";
import { useFormDraft } from "@/components/FormDraft";
import SaveButton from "@/components/SaveButton";
import { 给人看的错 } from "@/lib/action-error";
import { 没说原因 } from "@/lib/confirm-result";
import { showUndo } from "@/components/UndoBar";
import { 货已备好动作, 撤销备好动作, 安排发车动作, 点已发货动作, 撤销已发货动作, 改备货状态动作 } from "@/packs/finance/ui/projects/id/finance/shipment-actions";

export type 待办行 = {
  id: string; /** 第几批，和项目页发货卡同一个数；第 1 批不写 */ 批: number | null; 版本: string; status: string; 客户: string | null; /** 项目负责人（销售）的名字；没有负责人 = null */ 负责人: string | null; content: string | null; 期望日: string | null; method: string | null;
  address: string | null; receiverName: string | null; receiverPhone: string | null;
  /** 北京时间 YYYY-MM-DDTHH:mm */
  到车: string | null;
  trackingNo: string | null; arrangeNote: string | null;
  /** 已发货没签收、这个人能撤（T-1386），服务端算好 */
  可撤: boolean;
  /** 项目上现在的备货状态（值） */
  备货?: string | null;
};
type 回 = { ok: boolean; error?: string; 提示?: string; 还差?: string[]; 原单号?: string; 安排版本?: string };
type 办 = (id: string, fn: () => Promise<回>, 存好?: () => void) => Promise<回 | null>;

export default function ShipList({ 行们, 备, 运, 备货项 = [] }: { 行们: 待办行[]; 备: boolean; 运: boolean; /** 「未生产 / 生产中」，显示名取备货状态字典（T-1756） */ 备货项?: { value: string; label: string }[] }) {
  const router = useRouter();
  const 看 = useViewAs();
  const [忙, set忙] = useState<string | null>(null);
  const [话, set话] = useState<{ id: string; 字: string; 错: boolean } | null>(null);

  /** 话记在页面上：办完这一行可能挪到别的组或者不在了 */
  const 办事: 办 = async (id, fn, 存好) => {
    set忙(id);
    set话(null);
    let 抛: unknown;
    try {
      const r = await fn();
      if (r.ok) {
        存好?.();
        const 字 = r.提示 ?? (r.还差?.length ? "办好了" : null); // 项目进程还差哪几样是负责人的事，岗位看了没用，不写
        if (字) set话({ id, 字, 错: false });
      } else set话({ id, 字: r.error ?? 没说原因, 错: true });
      return r;
    } catch (e) {
      抛 = e;
      set话({ id, 字: 给人看的错(e, 没说原因, "保存"), 错: true });
      return null;
    } finally {
      set忙(null);
      连着才刷新(router, 抛);
    }
  };

  /** 点错当场能撤（T-1194）。撤销条换页还在，这里只发请求和刷新 */
  const 备好 = async (x: 待办行) => {
    const r = await 办事(x.id, () => 货已备好动作(x.id, x.版本));
    if (!r?.ok) return;
    showUndo({ 话: `已标为备好「${x.客户 ?? "—"}」`, 撤销: async () => { const 回 = await 撤销备好动作(x.id, x.版本); router.refresh(); return 回; } });
  };

  const 要备 = 备 ? 行们.filter((x) => x.status === "待备货") : [];
  const 要运 = 运 ? 行们.filter((x) => x.status === "已放行" || x.status === "已安排") : [];
  const 别的 = 行们.filter((x) => !要备.includes(x) && !要运.includes(x));
  const 说 = (id: string) => 话?.id === id && <div role={话.错 ? "alert" : "status"} className={话.错 ? "slist-err" : "muted"}>{话.字}</div>;

  return (
    <div data-testid="shipping-list">
      {话 && !行们.some((x) => x.id === 话.id) && 说(话.id)}
      {!要备.length && !要运.length && <p className="muted" data-testid="shipping-empty">还没有要办的</p>}
      {!!要备.length && <h2 className="slist-h">要备货 {要备.length}</h2>}
      {要备.map((x) => (
        <div key={x.id} className="slist-row">
          <单行 x={x} />
          {看 && <div className="slist-line">备货状态 {备货项.find((o) => o.value === x.备货)?.label ?? x.备货 ?? "—"}</div>}
          {!看 && <div className="slist-acts">
            <Select aria-label="备货状态" className="slist-prep" placeholder="备货状态" disabled={!!忙} value={x.备货 ?? undefined} options={备货项} onChange={(v: string) => void 办事(x.id, () => 改备货状态动作(x.id, v))} />
            <Button type="primary" loading={忙 === x.id} disabled={!!忙} onClick={() => void 备好(x)}>货已备好</Button>
          </div>}
          {说(x.id)}
        </div>
      ))}
      {!!要运.length && <h2 className="slist-h">要发运 {要运.length}</h2>}
      {要运.map((x) => (
        <div key={x.id} className="slist-row">
          <单行 x={x} 带状态 />
          <ShipForm x={x} 忙={忙} 办事={办事} 看={看} />
          {说(x.id)}
        </div>
      ))}
      {!!别的.length && <h2 className="slist-h">跟进中 {别的.length}</h2>}
      {别的.map((x) => (
        <div key={x.id} className="slist-row">
          <单行 x={x} 带状态 />
          {!看 && x.可撤 && <div className="slist-acts">
            <Button loading={忙 === x.id} disabled={!!忙} onClick={() => void 办事(x.id, () => 撤销已发货动作(x.id))}>撤回已发货</Button>
          </div>}
          {说(x.id)}
        </div>
      ))}
    </div>
  );
}

function 单行({ x, 带状态 }: { x: 待办行; 带状态?: boolean }) {
  const 行 = (字: string, 淡?: boolean) => <Tooltip title={字}><div className={`slist-line${淡 ? " muted" : ""}`}>{字}</div></Tooltip>;
  const 头 = <>{带状态 ? `${x.status} · ` : ""}<b>{x.客户 ?? "—"}</b>{x.批 ? ` · 第 ${x.批} 批` : ""} · 负责人 {x.负责人 ?? "—"} · 预计 {x.期望日 ?? "—"} · {x.method ?? "—"}</>;
  return (
    <>
      <Tooltip title={头}><div className="slist-line">{头}</div></Tooltip>
      {行(x.content || "整单（负责人还没填货）")}
      {行([x.receiverName, x.receiverPhone, x.address].filter(Boolean).join(" · ") || "—", true)}
    </>
  );
}

/** 叫车：填到车时间、单号 → 安排；发出点已发货（单号填了可以直接点）。自提：只看到车时间、点已发货 */
function ShipForm({ x, 忙, 办事, 看 }: { x: 待办行; 忙: string | null; 办事: 办; 看: boolean }) {
  const router = useRouter();
  // 只记人改过的格：没碰过的跟着刷新后的数走，发货时也不把旧单号写回去
  const [改, set改] = useState<{ 到车?: string; 单号?: string; 备注?: string }>({});
  const [看过安排, set看过安排] = useState<string | null>(null);
  // 自提没有这三格，叫车时留的草稿不带回、也不拦发货
  const 自提 = x.method === "自提";
  const 稿 = useFormDraft({ 开: !自提, 键: `发运安排:${x.id}`, 值: 改, 带回: (v) => set改((d) => ({ ...d, ...v })), on清空: () => set改({}) });
  // 填的单号和别人安排时的不同：同「安排」，看过原单号后再点一次才盖
  const [看过单号, set看过单号] = useState<string | null>(null);
  const 现改 = useRef(改);
  useEffect(() => { 现改.current = 改; });
  // 只清点下去那一刻交上去的几格：存的这会儿又往格子里打的字留着、草稿跟着，「已带回」那句收掉（带回的已经交上去了）
  const 存好 = () => {
    const 剩 = Object.fromEntries(Object.entries(现改.current).filter(([格, 字]) => 字 !== 改[格 as keyof typeof 改]));
    if (Object.keys(剩).length) 稿.存好接着填({});
    else if (Object.keys(改).length) 稿.存好了();
    set改(剩); set看过安排(null); set看过单号(null);
  };
  // 改了到车、备注没点「安排」就发货：只会交单号，那两格就丢了，先拦下说清
  const 没安排 = !自提 && ((改.到车 !== undefined && 改.到车 !== (x.到车 ?? "")) || (改.备注 !== undefined && 改.备注 !== (x.arrangeNote ?? "")));
  const 发走 = async () => {
    const r = await 办事(x.id, async () => 没安排 ? { ok: false as const, error: `到车时间或备注改了还没存，请先${改.到车 ?? x.到车 ? "" : "填到车时间、"}点「安排」，再点「已发货」` } : 点已发货动作(x.id, { trackingNo: 改.单号, 看过收件: 收件串(x), ...(看过单号 ? { overwrite: true, 看过单号 } : {}) }), 存好);
    if (r && !r.ok && r.原单号) set看过单号(r.原单号);
    if (!r?.ok) return;
    // 撤回带的那句（应收日、物流没动）要让人看到：走撤销条「撤成了一部分」那一档
    showUndo({ 话: `已标为发货「${x.客户 ?? "—"}」`, 撤销: async () => { const 回 = await 撤销已发货动作(x.id); router.refresh(); return 回.ok && 回.提示 ? { ...回, 有没撤成: true } : 回; } });
  };
  const 发货钮 = (
    <Button type={x.method === "自提" || x.status === "已安排" ? "primary" : "default"} disabled={!!忙} onClick={() => void 发走()}>{看过单号 ? "确认用我填的单号发货" : "已发货"}</Button>
  );
  // 看别人视角：只摆现有的到车时间、单号、备注
  if (看) return <div className="slist-line">到车 {x.到车?.replace("T", " ") ?? "—"}{x.method === "自提" ? "" : ` · 单号 ${x.trackingNo || "—"}`}{x.arrangeNote ? ` · ${x.arrangeNote}` : ""}</div>;
  if (x.method === "自提") {
    return (
      <>
        <div className="slist-line">到车 {x.到车?.replace("T", " ") ?? "—"}{x.arrangeNote ? ` · ${x.arrangeNote}` : ""}</div>
        <div className="slist-acts">{发货钮}</div>
      </>
    );
  }
  const 值 = { 到车: 改.到车 ?? x.到车 ?? "", 单号: 改.单号 ?? x.trackingNo ?? "", 备注: 改.备注 ?? x.arrangeNote ?? "" };
  const 安排 = async () => {
    const r = await 办事(x.id, () => 安排发车动作(x.id, { pickupAt: 值.到车, trackingNo: 值.单号, note: 值.备注, ...(看过安排 !== null ? { overwrite: true, 看过安排 } : {}) }), 存好);
    // 别人先安排过：提示里写着现有安排，看过后再点一次只盖这一版
    if (r && !r.ok && r.安排版本 !== undefined) set看过安排(r.安排版本);
    return { ok: !!r?.ok };
  };
  return (
    <>
      {稿.提示}
      <div className="slist-acts">
        <Input type="datetime-local" aria-label="到车时间" value={值.到车} onChange={(e) => set改((d) => ({ ...d, 到车: e.target.value }))} />
        <Input aria-label="物流单号" placeholder="物流单号" maxLength={100} value={值.单号} onChange={(e) => set改((d) => ({ ...d, 单号: e.target.value }))} />
        <Input className="slist-note" aria-label="发运备注" placeholder="备注" maxLength={200} value={值.备注} onChange={(e) => set改((d) => ({ ...d, 备注: e.target.value }))} />
        {/* 存成了钮上出「已保存」；没成的原话写在行里，钮直接回原样（原因在别处） */}
        <SaveButton type={x.status === "已放行" ? "primary" : "default"} disabled={!!忙} 未存={false} 原因在别处={() => true} 做={安排}>{看过安排 !== null ? "确认改成我填的" : "安排"}</SaveButton>
        {发货钮}
      </div>
    </>
  );
}
