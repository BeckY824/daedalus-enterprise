"use client";
/**
 * 财务页「待办」页签（T-1056，定稿二-11）：放行发货排最前，往下 到账 / 退款 / 改合同 / 开票 / 取消 / 结算。
 * 按钮只认读法回的标志；动作回错原样摆在那一行（行没了摆在页顶），并刷新。钱的事逐条办，只有放行能勾多单。
 * 到账 / 退款 / 合同点行开右侧对照面板（T-1077），办成一条换同一类的下一条；下一条在点之前按 id 记好。
 */
import { 看别人时收 } from "@/components/ViewAsContext";
import { useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { 连着才刷新 } from "@/lib/refresh-online";
import { Button, Checkbox, Input, Modal, Radio, Select } from "antd";
import { useConsequence } from "@/components/ConsequenceDialog";
import EmptyBlock from "@/components/EmptyBlock";
import { LinkPending } from "@/components/NavProgress";
import { useFormDraft } from "@/components/FormDraft";
import { 金额 } from "@/lib/currency";
import { 给人看的错 } from "@/lib/action-error";
import { 没说原因 } from "@/lib/confirm-result";
import { 无凭证原因字, 没凭证要选话, 其他原因前缀, 其他原因上限, type 无凭证原因 } from "@/lib/project-core/proof-rules";
import type { 财务待办数据, 待办行, 待办类, 到账行, 放行行, 合同行 } from "@/packs/finance/lib/board/board-todo";
import { 补充 } from "@/packs/finance/lib/board/contract-delta";
import InvoiceAskList from "@/packs/finance/ui/invoicing/InvoiceAskList";
import { 确认回款Action, 退回凭证Action } from "@/packs/finance/ui/projects/id/proof-actions";
import { 确认退款, 退回退款Action } from "@/packs/finance/ui/projects/id/finance/refund-actions";
import ApproveNote from "@/components/ApproveNote";
import { 审变更Action } from "@/packs/finance/ui/projects/id/finance/contract-change-actions";
import { 批量放行动作 } from "@/packs/finance/ui/projects/id/finance/shipment-actions";
import ShipRelease from "@/packs/finance/ui/projects/id/finance/ShipRelease";
import TodoDrawer from "@/packs/finance/ui/invoicing/board/TodoDrawer";
import { 同意后果 } from "@/packs/finance/ui/invoicing/board/agree-consequence";
import ReasonWrite, { 填写缺话 } from "@/components/ReasonWrite";
import { useReasonGate, 手写设定 } from "@/components/ReasonWriteGate";
import { 规整手填原因 } from "@/lib/enterprise/reason-text";
import TodoOldOrders from "@/packs/finance/ui/invoicing/board/TodoOldOrders";
import { 确认退货Action } from "@/packs/finance/ui/projects/id/finance/platform-actions";
import type { 面板类 } from "@/packs/finance/lib/board/todo-detail";

const 类名: Record<待办类, string> = { 放行: "放行发货", 底价: "待填参考底价", 到账: "待确认到账", 退款: "待确认退款", 合同: "待审合同", 开票: "待开票", 取消: "待确认取消", 退货: "待确认退货", 结算: "待确认结算" };
type 结果 = { ok: boolean; error?: string };
type 退回中 = { 类: "到账" | "退款" | "合同"; 行: 待办行 };
type 放行回 = { 名: string; ok: boolean; error?: string };

const 钱 = (n: number | null, c: string | null) => (n == null || !c ? "—" : 金额(n, c));

function 行({ x, 错, 勾, 子, 下, 选中, 打开字 = "打开", 看 }: { 看?: () => void; 打开字?: string; x: 待办行 & { 种类?: string }; 错?: string; 勾?: ReactNode; 子: ReactNode; 下?: ReactNode; 选中?: boolean }) {
  const 加减 = 补充(x.种类, x.金额);
  const 改价 = x.原金额 != null;
  return (
    <li className={`ftd-row${选中 ? " on" : ""}${看 ? " ftd-can" : ""}`} data-testid="ftd-row" data-id={x.id}>
      <span className="ftd-pick">{勾}</span>
      <span className="ftd-main">
        {看
          ? <button type="button" className="ftd-name ftd-open" data-tip={[x.客户, x.项目].filter(Boolean).join(" · ")} onClick={看}>{x.客户 ?? "—"} · {x.项目}</button>
          : <span className="ftd-name" data-tip={[x.客户, x.项目].filter(Boolean).join(" · ")}>{x.客户 ?? "—"} · {x.项目}</span>}
        {x.附注 && <span className="ftd-sub" data-tip={x.附注}>{x.附注}</span>}
        {下}
      </span>
      <span className={!加减 && !改价 && 钱(x.金额, x.币种) === "—" ? "ftd-money muted" : "ftd-money"}>{加减 ? `${加减 === "加" ? "＋" : "－"}${钱(Math.abs(x.金额!), x.币种)}` : 改价 ? `${钱(x.原金额!, x.原币种 ?? null)} → ${钱(x.金额, x.币种)}` : 钱(x.金额, x.币种)}</span>
      <span className="ftd-who">{x.提人 ?? "—"}</span>
      <span className="ftd-days">{x.天 === 0 ? "刚到" : `等 ${x.天} 天`}</span>
      <span className="ftd-acts">
        {子}
        {x.链 && <Link href={x.链}>{打开字}<LinkPending /></Link>}
      </span>
      {错 && <span role="alert" className="ftd-err">{错}</span>}
    </li>
  );
}

const 不能办 = <T,>(x: T): T => ({ ...x, 能办: false });

export function 放行清单({ 单们 }: { 单们: readonly 待办行[] }) {
  return (
    <>
      <div>共 {单们.length} 单，逐单回结果</div>
      <ul className="ftd-picks">{单们.map((x) => <li key={x.id}>{x.客户 ?? "—"} · {x.项目}</li>)}</ul>
    </>
  );
}

function 节({ 类, 数, 头, children }: { 类: 待办类; 数: number; 头?: ReactNode; children: ReactNode }) {
  if (!数) return null;
  return (
    <section className="ftd-sec" id={`ftd-${类}`} aria-label={类名[类]} data-testid={`ftd-${类}`}>
      <div className="ftd-head"><h2>{类名[类]}（{数}）</h2>{头}</div>
      <ul className="ftd-list">{children}</ul>
    </section>
  );
}

function Todo({ 数据 }: { 数据: 财务待办数据 | null }) {
  const router = useRouter();
  const [忙, set忙] = useState<string | null>(null);
  const [错们, set错们] = useState<Record<string, string>>({});
  const [附言, set附言] = useState<Record<string, string>>({});
  const [勾的, set勾的] = useState<string[]>([]);
  const [放回, set放回] = useState<放行回[] | null>(null);
  const [开着, set开着] = useState<string | null>(null);
  const [放错, set放错] = useState<{ id: string; 话: string } | null>(null);
  const [退, set退] = useState<退回中 | null>(null);
  const [原因, set原因] = useState("");
  const [哪张, set哪张] = useState<string | null>(null);
  const [退错, set退错] = useState<string | null>(null);
  const [问凭证, set问凭证] = useState<到账行 | null>(null);
  const [选, set选] = useState<无凭证原因 | null>(null);
  const [面板, set面板] = useState<{ 类: 面板类; 行: 待办行 } | null>(null);
  const [办掉, set办掉] = useState<string[]>([]);
  const 列 = useRef<HTMLDivElement>(null);
  const [问后果, 后果框] = useConsequence();
  const 取着后果 = useRef(false);
  const 原因门槛 = useReasonGate();
  const 稿 = useFormDraft({ 键: 退 ? `财务待办退回:${退.类}:${退.行.id}` : null, 开: !!退, 值: { 原因 }, 带回: (v) => set原因(v.原因 ?? "") });
  if (!数据) return null;

  /** 面板里这一类还排着的：能办、有项目、本次没办过的 */
  const 全行 = (类: 面板类): 待办行[] => 数据[类];
  const 队of = (类: 面板类) => 全行(类).filter((x) => x.projectId !== null && x.能办 && !(类 === "合同" && (x as 合同行).自己提) && !办掉.includes(x.id));
  const 看 = (类: 面板类, x: 待办行) => { set办掉([]); set错们((m) => ({ ...m, [x.id]: "" })); set面板({ 类, 行: x }); };

  const 做 = async (id: string, 动: () => Promise<结果>): Promise<结果> => {
    // 下一条要在点之前记好：刷新后列表会换
    let 下: 待办行 | null = null;
    if (面板) {
      const 队 = 队of(面板.类), i = 队.findIndex((x) => x.id === id);
      下 = [...队.slice(i + 1), ...队.slice(0, Math.max(i, 0))].find((x) => x.id !== id) ?? null;
    }
    set忙(id);
    set错们((m) => ({ ...m, [id]: "" }));
    let r: 结果, 抛: unknown;
    try { r = await 动(); } catch (e) { 抛 = e; r = { ok: false, error: 给人看的错(e, 没说原因, "保存") }; }
    set忙(null);
    if (!r.ok) set错们((m) => ({ ...m, [id]: r.error ?? "没办成" }));
    else {
      set办掉((a) => [...a, id]);
      set面板((p) => (p?.行.id === id ? (下 ? { 类: p.类, 行: 下 } : null) : p));
    }
    连着才刷新(router, 抛);
    return r;
  };

  const 确认到账 = async (x: 到账行, 无凭证?: 无凭证原因) => {
    // 汇率待补的不问凭证：直接交给服务端，回「先补汇率」那句
    if (!x.凭证.length && !无凭证 && !x.汇率待补) { set选(null); set问凭证(x); return; }
    const r = await 做(x.id, () => 确认回款Action(x.id, 无凭证, { 金额: x.金额, 币种: x.币种 }, ...(附言[x.id] ? [附言[x.id]] as const : [])));
    // 页面上看着有凭证、其实刚被退回：直接问选哪种
    if (!r.ok && r.error === 没凭证要选话 && !无凭证) { set选(null); set问凭证(x); return; }
    set问凭证(null);
  };

  const 确认退 = (x: 待办行) => 做(x.id, () => 确认退款(x.id, { 金额: x.金额, 币种: x.币种 }, ...(附言[x.id] ? [附言[x.id]] as const : [])));
  const 附一句格 = (id: string) => <ApproveNote 值={附言[id] ?? ""} 改={(v) => set附言((a) => ({ ...a, [id]: v }))} 忙={!!忙} />;
  const 同意合同 = (x: 合同行) => 做(x.id, () => 审变更Action(x.projectId, x.id, { 同意: true, 附言: 附言[x.id], 看到的: x.看到的, 看到的钱: { 金额: x.金额, 币种: x.币种 } }));
  // 忙 要等下一帧才灰按钮，连点靠 ref 挡
  const 问同意 = async (x: 合同行) => {
    if (取着后果.current) return;
    取着后果.current = true;
    set忙(x.id);
    const 后果 = await 同意后果(x.id);
    取着后果.current = false;
    set忙(null);
    void 问后果({ 题: "同意这次合同变更？", 后果, 是: "同意", 否: "再想想", 危: false, 做: () => 同意合同(x) });
  };
  const 关退 = () => { set退(null); set原因(""); set退错(null); set哪张(null); };
  const 退字 = 退?.类 === "合同" ? "不同意" : "退回"; // 合同变更叫「不同意」，和项目页一处叫法（T-1423）
  const 到账退 = 退?.类 === "到账" ? (退.行 as 到账行) : null;
  // 开关开着时退回凭证和项目页（ProofFiles）同一格、同一上限（T-1536）；草稿仍由上面的 稿 存
  const 填写 = 到账退 && 原因门槛 ? 手写设定(原因门槛, "凭证退回", "退回原因", null, { 提示: `写清哪里不对、要对方怎么改，至少 ${原因门槛.字} 个字` }) : null;
  const 不能交 = 填写 ? !!填写缺话(原因, 填写) : !原因.trim();
  const 交退回 = async () => {
    if (!退 || 不能交) return;
    const 话 = 填写 ? 规整手填原因(原因) : 原因.trim();
    const r = await 做(退.行.id, () => (
      退.类 === "到账" ? 退回凭证Action(哪张 ?? 到账退!.凭证[0]?.id ?? "", 填写 ? 话 : `${其他原因前缀}${话}`)
        : 退.类 === "退款" ? 退回退款Action(退.行.id, 话)
          : 审变更Action(退.行.projectId!, 退.行.id, { 同意: false, 原因: 话, 看到的: (退.行 as 合同行).看到的 })));
    if (!r.ok) { set退错(r.error ?? "没办成"); return; }
    稿.存好了();
    关退();
  };

  const 能放们 = 数据.放行.filter((x) => x.能办 && x.数?.款齐 === true);
  const 要放 = 能放们.filter((x) => 勾的.includes(x.id));
  const 批量 = async () => {
    set忙("批量");
    set放回(null);
    let 抛: unknown;
    const 名 = new Map(要放.map((x) => [x.id, `${x.客户 ?? "—"} · ${x.项目}`]));
    try {
      const r = await 批量放行动作(要放.map((x) => ({ id: x.id, version: x.版本 }))) as (结果 & { id: string })[];
      set放回(r.map((y) => ({ 名: 名.get(y.id) ?? "—", ok: y.ok, error: y.error })));
      set勾的([]);
    } catch (e) {
      抛 = e;
      set放回([{ 名: "批量放行", ok: false, error: 给人看的错(e, 没说原因, "保存") }]);
    }
    set忙(null);
    连着才刷新(router, 抛);
  };

  const 数们: [待办类 | "老订单", number][] = [
    ["放行", 数据.放行.length], ["底价", 数据.底价.length], ["到账", 数据.到账.length], ["退款", 数据.退款.length], ["合同", 数据.合同.length],
    ["开票", 数据.开票.length], ["取消", 数据.取消.length], ["退货", 数据.退货.length], ["结算", 数据.结算.length],
    ["老订单", 数据.老订单?.总数 ?? 0],
  ];
  const 有 = 数们.filter(([, n]) => n > 0);
  const 在场 = new Set([...数据.放行, ...数据.底价, ...数据.到账, ...数据.退款, ...数据.合同, ...数据.取消, ...数据.退货, ...数据.结算].map((x) => x.id));
  const 走了的 = Object.entries(错们).filter(([id, e]) => e && !在场.has(id));
  // 按 id 找；刷新后找不到：办失败的留在原条，别的取第一条
  const 面板行 = 面板 && (全行(面板.类).find((x) => x.id === 面板.行.id && !办掉.includes(x.id))
    ?? (错们[面板.行.id] ? 面板.行 : 队of(面板.类)[0]));
  // 换成了别的一条就记新编号；这一类办空了就真关掉，之后来的新条目不自己弹
  if (面板 && 面板行?.id !== 面板.行.id) set面板(面板行 ? { 类: 面板.类, 行: 面板行 } : null);
  const 退类 = 面板 && 面板.类 !== "取消" && 面板.类 !== "结算" && 面板.类 !== "退货" && 面板.类 !== "底价" ? 面板.类 : null;
  const 面板退 = 面板行 && 退类 && (退类 !== "到账" || (面板行 as 到账行).凭证.length > 0) ? () => { 关退(); set退({ 类: 退类, 行: 面板行 }); } : undefined;
  const 放开 = 数据.放行.find((x) => x.id === 开着) ?? null;
  const 放错走了 = 放错 && !数据.放行.some((x) => x.id === 放错.id) ? 放错.话 : null;

  return (
    <div className="ftd" data-testid="finance-todo" ref={列} tabIndex={-1}>
      {走了的.map(([id, e]) => <div key={id} role="alert" className="ftd-err">{e}</div>)}
      {放错走了 && <div role="alert" className="ftd-err">{放错走了}</div>}
      {放回 && (
        <ul className="ftd-results" data-testid="ftd-results">
          {放回.map((x, i) => <li key={i} className={x.ok ? undefined : "ftd-err"}>{x.名}：{x.ok ? "已放行" : x.error}</li>)}
        </ul>
      )}
      {!有.length ? <EmptyBlock title="现在没有要办的" /> : (
        <nav className="ftd-counts" aria-label="待办条数">
          {有.map(([类, n]) => (
            <button key={类} type="button" onClick={() => document.getElementById(`ftd-${类}`)?.scrollIntoView({ behavior: "smooth", block: "start" })}>{类 === "老订单" ? "老订单提成待定" : 类名[类]} <b>{n}</b></button>
          ))}
        </nav>
      )}

      <节 类="放行" 数={数据.放行.length} 头={能放们.length > 0 && (
        <>
          <Button type="primary" size="small" loading={忙 === "批量"} disabled={!!忙 || !要放.length}
            onClick={() => void 问后果({ 题: `放行 ${要放.length} 单发货？`, 后果: [], 补充: <放行清单 单们={要放} />, 是: "放行", 否: "再想想", 危: false, 做: 批量 })}>{要放.length ? `放行所选（${要放.length}）` : "先勾要放行的单"}</Button>
          {要放.length < 能放们.length && <Button size="small" type="text" disabled={!!忙} onClick={() => set勾的(能放们.map((x) => x.id))}>勾上全部款齐的（{能放们.length} 单）</Button>}
        </>
      )}>
        {数据.放行.map((x: 放行行) => (
          <行 key={x.id} x={{ ...x, 附注: [x.期望日 ? `期望 ${x.期望日.slice(5)} 发货` : "没填期望发货日", x.数?.款齐 === true ? "款齐" : x.数?.款齐 === false ? "款没齐" : "款要人工看"].join(" · ") }}
            错={放错?.id === x.id ? 放错.话 : 错们[x.id]} 选中={勾的.includes(x.id)}
            勾={x.能办 && x.数?.款齐 === true && <Checkbox aria-label={`勾选 ${x.项目}`} checked={勾的.includes(x.id)} onChange={(e) => set勾的((a) => (e.target.checked ? [...a, x.id] : a.filter((i) => i !== x.id)))} />}
            子={x.能办 && <Button size="small" disabled={!!忙} onClick={() => { set放错(null); set开着(x.id); }}>放行</Button>} />
        ))}
      </节>

      <节 类="底价" 数={数据.底价.length}>{数据.底价.map((x) => (
        <行 key={x.id} x={x} 错={错们[x.id]} 看={x.能办 ? () => 看("底价", x) : undefined}
          子={x.能办 && <Button size="small" type="primary" ghost disabled={!!忙} onClick={() => 看("底价", x)}>去填</Button>} />
      ))}</节>

      <节 类="到账" 数={数据.到账.length}>
        {数据.到账.map((x) => (
          <行 key={x.id} x={x} 错={错们[x.id]} 看={x.projectId === null ? undefined : () => 看("到账", x)}
            下={x.projectId === null ? <span className="ftd-sub ftd-wrap">平台批款，到批次里确认 · 到账 {x.到账日}</span> : (
              <span className="ftd-sub ftd-wrap">
                {x.汇率待补 && <><span className="pay-fx-todo">汇率待补</span> · </>}付款方 {x.付款方 || "没填"} · 到账 {x.到账日} · {x.凭证.length ? x.凭证.map((a) => <a key={a.id} href={`/api/attachments/${a.id}`} target="_blank" rel="noreferrer">{a.name}</a>) : x.凭证退回过 ? "凭证已退回，等重传" : "没有凭证"}
              </span>
            )}
            子={x.能办 && (
              <>
                <Button size="small" type="primary" ghost loading={忙 === x.id} disabled={!!忙} onClick={() => void 确认到账(x)}>确认</Button>
                {附一句格(x.id)}
                {x.凭证.length > 0 && <Button size="small" type="text" disabled={!!忙} onClick={() => { 关退(); set退({ 类: "到账", 行: x }); }}>退回</Button>}
              </>
            )} />
        ))}
      </节>

      <节 类="退款" 数={数据.退款.length}>
        {数据.退款.map((x) => (
          <行 key={x.id} x={x} 错={错们[x.id]} 看={() => 看("退款", x)}
            子={x.能办 && (
              <>
                <Button size="small" type="primary" ghost loading={忙 === x.id} disabled={!!忙}
                  onClick={() => void 问后果({ 题: `确认退款 ${钱(x.金额, x.币种)}？`, 后果: [], 是: "确认退款", 否: "再想想", 危: false, 做: () => 确认退(x) })}>确认</Button>
                {附一句格(x.id)}
                <Button size="small" type="text" disabled={!!忙} onClick={() => { 关退(); set退({ 类: "退款", 行: x }); }}>退回</Button>
              </>
            )} />
        ))}
      </节>

      <节 类="合同" 数={数据.合同.length}>
        {数据.合同.map((x) => (
          <行 key={x.id} x={x} 错={错们[x.id]} 看={() => 看("合同", x)}
            下={(x.自己提 || x.丢单) && <span className="ftd-sub ftd-wrap">{x.自己提 ? "您发起的，要另一位审" : "项目已丢单，只能不同意"}</span>}
            子={x.能办 && (
              <>
                {!x.丢单 && (
                  <Button size="small" type="primary" ghost loading={忙 === x.id} disabled={!!忙}
                    onClick={() => void 问同意(x)}>同意</Button>
                )}
                {!x.丢单 && 附一句格(x.id)}
                <Button size="small" type="text" disabled={!!忙} onClick={() => { 关退(); set退({ 类: "合同", 行: x }); }}>不同意</Button>
              </>
            )} />
        ))}
      </节>

      {数据.开票.length > 0 && <div id="ftd-开票"><InvoiceAskList 行={数据.开票} /></div>}

      <节 类="取消" 数={数据.取消.length}>
        {数据.取消.map((x) => (
          <行 key={x.id} x={x} 错={错们[x.id]} 看={() => 看("取消", x)}
            子={x.能办 && <Button size="small" type="primary" ghost loading={忙 === x.id} disabled={!!忙} onClick={() => 看("取消", x)}>办理</Button>} />
        ))}
      </节>
      <节 类="退货" 数={数据.退货.length}>
        {数据.退货.map((x) => (
          <行 key={x.id} x={x} 错={错们[x.id]} 看={x.能办 ? () => 看("退货", x) : undefined}
            子={x.能办 && <Button size="small" type="primary" ghost loading={忙 === x.id} disabled={!!忙} onClick={() => 看("退货", x)}>办理</Button>} />
        ))}
      </节>
      <节 类="结算" 数={数据.结算.length}>
        {数据.结算.map((x) => (
          <行 key={x.id} x={x} 错={错们[x.id]} 看={x.能办 ? () => 看("结算", x) : undefined}
            子={x.能办 && <Button size="small" type="primary" ghost disabled={!!忙} onClick={() => 看("结算", x)}>办理</Button>} />
        ))}
      </节>
      {数据.老订单 && <TodoOldOrders 数据={数据.老订单} />}

      {面板 && 面板行 && (
        <TodoDrawer 类={面板.类} x={面板行} 剩={队of(面板.类).length} 忙={!!忙} 错={错们[面板行.id]} on关={() => set面板(null)} 退回={面板退} 办取消={(动) => 做(面板行.id, 动)}
          附言格={(面板.类 === "合同" || 面板.类 === "退款" || 面板.类 === "到账") && 附一句格(面板行.id)}
          结算走={() => void 做(面板行.id, async () => ({ ok: true }))} 底价走={() => { set办掉((a) => [...a, 面板行.id]); set面板(null); setTimeout(() => 列.current?.focus(), 400); router.refresh(); }} 结算留={(话) => set错们((m) => ({ ...m, [面板行.id]: 话 }))}
          确认={(y) => (面板.类 === "退货" ? 做(y.id, () => 确认退货Action(y.批!, y.projectId!, y.金额!)) : 面板.类 === "到账" ? 确认到账(y as 到账行) : 面板.类 === "退款" ? 确认退(y) : 同意合同(y as 合同行))} />
      )}

      {后果框}
      <Modal open={!!放开} title={放开 ? `放行发货 · ${放开.项目}` : ""} footer={null} onCancel={() => set开着(null)} destroyOnClose>
        {放开 && (
          <>
            <ShipRelease projectId={放开.projectId} 单={{ id: 放开.id, 版本: 放开.版本 }} 数={放开.数} 追款人们={数据.追款人们} 默认追款人={放开.默认追款人} 默认币={放开.默认币}
              onError={(e) => set放错(e ? { id: 放开.id, 话: e } : null)} />
            {放错?.id === 放开.id && <div role="alert" className="ftd-err">{放错.话} <Link href={放开.链}>打开<LinkPending /></Link></div>}
          </>
        )}
      </Modal>

      <Modal open={!!退} title={退 ? `${退字} · ${退.行.项目}` : ""} okText={退字} cancelText="取消" confirmLoading={!!退 && 忙 === 退.行.id} okButtonProps={{ disabled: 不能交 }} onOk={() => void 交退回()} onCancel={() => { 稿.丢掉(); 关退(); }}>
        {稿.提示}
        {到账退 && 到账退.凭证.length > 1 && <Select aria-label="退回哪个凭证" className="ftd-full" value={哪张 ?? 到账退.凭证[0].id} options={到账退.凭证.map((a) => ({ value: a.id, label: a.name }))} onChange={set哪张} />}
        {填写 ? <ReasonWrite 填写={填写} 写={原因} on写={(v) => { set原因(v); set退错(null); }} />
          : <Input.TextArea aria-label={`${退字}原因`} rows={3} maxLength={到账退 ? 其他原因上限 : 200} placeholder={`${退字}原因（必填）`} value={原因} onChange={(e) => { set原因(e.target.value); set退错(null); }} />}
        {退错 && <p role="alert" className="ftd-err">{退错}</p>}
      </Modal>

      <Modal open={!!问凭证} title="这笔回款还没有凭证" okText="确认回款" cancelText="先不确认" okButtonProps={{ disabled: !选 }} confirmLoading={!!问凭证 && 忙 === 问凭证.id} onOk={() => { if (问凭证 && 选) void 确认到账(问凭证, 选); }} onCancel={() => set问凭证(null)} destroyOnClose>
        <Radio.Group value={选} onChange={(e) => set选(e.target.value)}>
          {(["cash", "later", ...(问凭证?.平台单 ? ["platform" as const] : [])] as 无凭证原因[]).map((k) => <Radio key={k} value={k}>{无凭证原因字[k]}</Radio>)}
        </Radio.Group>
      </Modal>
    </div>
  );
}

/** 看别人视角时收起写入钮，看的内容不变 */
export default 看别人时收(Todo, ({ 数据 }) => ({ 数据: 数据 && { ...数据, 放行: 数据.放行.map(不能办), 底价: 数据.底价.map(不能办), 到账: 数据.到账.map(不能办), 退款: 数据.退款.map(不能办), 合同: 数据.合同.map(不能办), 取消: 数据.取消.map(不能办), 退货: 数据.退货.map(不能办), 结算: 数据.结算.map(不能办), 老订单: 数据.老订单 && { ...数据.老订单, 行: 数据.老订单.行.map(不能办) } } }));
