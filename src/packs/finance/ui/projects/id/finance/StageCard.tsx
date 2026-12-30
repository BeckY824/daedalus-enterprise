"use client";

/**
 * 项目页「付款阶段」卡（T-1056 界面-04）。段、到没到、能点什么都由服务端给（stage-card.ts）。
 * 整张表一起存；没办成的原话留在按钮旁，填过的不清。
 */
import { 看别人时收 } from "@/components/ViewAsContext";
import { useEffect, useRef, useState } from "react";
import { useBusyRefresh, useCloseWhenFresh } from "@/lib/busy-refresh";
import { 展开并滚 } from "@/lib/flash";
import { useLinkFocus, 指着 } from "@/lib/link-focus";
import { 付款阶段落点 } from "@/lib/project/proof-card";
import { Button, Card, Checkbox, ConfigProvider, Input, InputNumber, Select } from "antd";
import AmountInput, { 金额认不出 } from "@/components/AmountInput";
import DatePicker from "@/components/BusinessDatePicker";
import { useFormDraft } from "@/components/FormDraft";
import { 给人看的错 } from "@/lib/action-error";
import { businessDayjs } from "@/lib/business-clock";
import { 没说原因 } from "@/lib/confirm-result";
import { 币种名, 金额 } from "@/lib/currency";
import { 阶段触发们, 天数算法们 } from "@/lib/project/finance-board/states";
import type { 付款阶段卡数据 } from "@/packs/finance/lib/board/stage-card";
import type { 阶段输入 } from "@/packs/finance/lib/board/stage-db";
import { 存付款阶段Action, 改冲抵Action } from "@/packs/finance/ui/projects/id/finance/stage-actions";
import { 转抵多收 } from "@/packs/finance/ui/projects/id/finance/surplus-actions";
import RefundForm from "@/packs/finance/ui/projects/id/finance/RefundForm";
import { 付足话 } from "@/packs/finance/ui/projects/id/finance/contract-paid-words";

type 段 = 付款阶段卡数据["段们"][number];
type 行 = {
  key: string; id?: string; name: string; amount: number | null; percent: number | null; currency?: string;
  triggerEvent: string | null; days: number | null; dayKind: string | null; shipBatch?: number | null; dueDate: string; retention: boolean; beforeShip: boolean;
  /** 带初值时天数认到了、工作日还是自然日没分清：空着等人选，不按默认补 */
  待选天?: boolean;
};
type 错 = { 处: string; 话: string } | null;

/** 别处带来的付款阶段初值（合同识别用）：只打开编辑框带好，存不存由人定 */
export type 带来的段 = Pick<行, "name" | "amount" | "percent" | "triggerEvent" | "days" | "dayKind">;
const 接口们 = new Map<string, (行们: 带来的段[]) => void>();
/** 回 false = 页面上没有这个项目的付款阶段卡 */
export function 带初值打开付款阶段(projectId: string, 行们: 带来的段[]): boolean {
  const 接 = 接口们.get(projectId);
  接?.(行们);
  return !!接;
}

/** 录的是比例就交比例，不然交金额（服务端按这个记） */
const 成行 = (s: 段): 行 => ({
  key: s.id, id: s.id, name: s.name, amount: s.percent == null ? s.amount : null, percent: s.percent, currency: s.currency,
  triggerEvent: s.triggerEvent, days: s.days, dayKind: s.dayKind, shipBatch: s.shipBatch, dueDate: s.手填日 ? s.dueDate ?? "" : "", retention: s.retention, beforeShip: s.beforeShip,
});
const 空行 = (): 行 => ({ key: `新${Math.random().toString(36).slice(2)}`, name: "", amount: null, percent: null, triggerEvent: null, days: null, dayKind: null, dueDate: "", retention: false, beforeShip: false });
const 成输入 = ({ key: _, 待选天: _待选, dueDate, ...x }: 行): 阶段输入 => ({ ...x, dueDate: dueDate || null });
const 改了日期 = (x: 行, s: 段 | undefined) => !!s && (() => {
  const 原 = 成行(s);
  return x.triggerEvent !== 原.triggerEvent || x.days !== 原.days || x.dayKind !== 原.dayKind || (x.shipBatch ?? null) !== (原.shipBatch ?? null) || x.dueDate !== 原.dueDate;
})();
const 带批 = (t: string | null) => t === "发货" || t === "签收";
const 触发话 = (s: 段) => [带批(s.triggerEvent) ? `${s.shipBatch ? `第 ${s.shipBatch} 批` : "最后一批"}${s.triggerEvent}` : s.triggerEvent ?? "—", s.days != null ? `后 ${s.days} 天（${s.dayKind ?? "自然日"}）` : ""].join("");
const 到账话 = { 到齐: "已到齐", 部分: "部分到账", 没到: "没到账" } as const;
const 开票话 = { 已开: "已开票", 部分开: "部分开票", 没开: "没开票" } as const;
/** 一行头：名字太长只省名字，后面几格不截，放不下就换行 */
const 行头 = ({ 名, 格 }: { 名: string; 格: string[] }) => (
  <div className="stg-head" data-testid="stage-head">
    <span className="stg-name" data-tip={名}>{名}</span>
    <span className="stg-facts">{格.map((话, i) => <span className="stg-fact" key={i}>{话}</span>)}</span>
  </div>
);

function 办事(刷新: () => void, set忙: (v: string) => void, set错: (v: 错) => void) {
  return async (处: string, fn: () => Promise<{ ok: boolean; error?: string }>, 存好?: () => void) => {
    set忙(处);
    set错(null);
    try {
      const r = await fn();
      if (r.ok) 存好?.();
      else set错({ 处, 话: r.error ?? 没说原因 });
      刷新();
    } catch (e) {
      set错({ 处, 话: 给人看的错(e, 没说原因, "保存") });
    } finally {
      set忙("");
    }
  };
}
const 错行 = (错: 错, 处: string) => 错?.处 === 处 && <div role="alert" className="fin-err">{错.话}</div>;

function Stage表({ projectId, 数据, 关, 初 }: { projectId: string; 数据: 付款阶段卡数据; 关: (超时?: boolean) => void; 初?: 带来的段[] | null }) {
  // 打开那一刻的样子：刷新回来的新数不冲掉手上填的
  const [起] = useState(() => ({ 版: 数据.版, 段们: 数据.段们 }));
  const [行们, set行们] = useState<行[]>(() => (起.段们.length ? 起.段们.map(成行) : 初?.length ? 初.map((x) => ({ ...空行(), ...x, 待选天: x.days != null && !x.dayKind })) : [空行()]));
  const [原因, set原因] = useState("");
  const [忙, set忙, 刷新] = useBusyRefresh("");
  const [错, set错] = useState<错>(null);
  const [问原因, set问原因] = useState(false);
  const 办 = 办事(刷新, set忙, set错);
  const [成了, 办成] = useCloseWhenFresh(忙, 关);
  const 稿 = useFormDraft({ 键: `付款阶段:${projectId}:${起.版}`, 值: { 行们, 原因 }, 带回: (v) => { if (v.行们) set行们(v.行们); if (v.原因 !== undefined) set原因(v.原因); } });
  const 改 = (key: string, 补: Partial<行>) => { set错(null); set行们((l) => l.map((x) => (x.key === key ? { ...x, ...补 } : x))); };
  const 要原因 = 数据.要原因 && (问原因 || 行们.some((x) => 改了日期(x, 起.段们.find((s) => s.id === x.id))));
  const 认不出 = 行们.some((x) => 金额认不出(x.amount));
  const 天待选 = 行们.some((x) => x.待选天 && x.days != null && !x.dayKind);
  const 存 = () => 办("表", async () => {
    const r = await 存付款阶段Action(projectId, 行们.map(成输入), 原因, 起.版);
    if (!r.ok && r.error?.includes("要写原因")) set问原因(true);
    return r;
  }, () => { 稿.存好了(); 办成(); });
  return (
    <div data-testid="stage-form">
      {稿.提示}
      {/* 点了保存到收框之间锁住：这时改的字收框就没了；没存成立刻放开（T-1367）。保存钮在外面，照旧转圈 */}
      <ConfigProvider componentDisabled={成了 || !!忙}>
      {行们.map((x, i) => (
        <div className="stg-item" key={x.key}>
          <div className="stg-grid">
            <Input className="stg-wide" aria-label={`第 ${i + 1} 段名称`} placeholder="名称" maxLength={50} value={x.name} onChange={(e) => 改(x.key, { name: e.target.value })} />
            <AmountInput 原因在格下 aria-label={`第 ${i + 1} 段金额`} placeholder="金额" min={0} precision={2} currency={x.currency ?? 数据.币们[0]?.币种 ?? "CNY"} value={x.amount} onChange={(v) => 改(x.key, { amount: v, ...(v != null ? { percent: null } : {}) })} />
            <InputNumber aria-label={`第 ${i + 1} 段比例`} placeholder="或比例" suffix="%" min={0} max={100} value={x.percent} onChange={(v) => 改(x.key, { percent: v, ...(v != null ? { amount: null } : {}) })} />
            {数据.币们.length > 1 && <Select className="stg-wide" aria-label={`第 ${i + 1} 段币种`} placeholder="币种" value={x.currency} options={数据.币们.map((b) => ({ value: b.币种, label: 币种名(b.币种) }))} onChange={(v: string) => 改(x.key, { currency: v })} />}
            <Select aria-label={`第 ${i + 1} 段触发事件`} placeholder="触发事件" allowClear value={x.triggerEvent ?? undefined} options={阶段触发们.map((v) => ({ value: v, label: v }))} onChange={(v?: string) => 改(x.key, { triggerEvent: v ?? null, ...(带批(v ?? null) ? {} : { shipBatch: null }) })} />
            {带批(x.triggerEvent) && <InputNumber aria-label={`第 ${i + 1} 段第几批`} placeholder="最后一批" prefix="第几批" min={1} max={999} precision={0} value={x.shipBatch} onChange={(v) => 改(x.key, { shipBatch: v })} />}
            <DatePicker prefix="应收日" placeholder="年-月-日" format="YYYY-MM-DD" aria-label={`第 ${i + 1} 段应收日`} value={x.dueDate ? businessDayjs(x.dueDate) : null} onChange={(d) => 改(x.key, { dueDate: d ? d.format("YYYY-MM-DD") : "" })} />
            <InputNumber aria-label={`第 ${i + 1} 段天数`} placeholder="几天" prefix="事件后" suffix="天" min={0} max={3650} precision={0} value={x.days} onChange={(v) => 改(x.key, { days: v, dayKind: x.dayKind ?? (v == null || x.待选天 ? null : "自然日") })} />
            <Select aria-label={`第 ${i + 1} 段天数算法`} placeholder="哪种天" value={x.dayKind ?? (x.待选天 ? undefined : "自然日")} options={天数算法们.map((v) => ({ value: v, label: v }))} onChange={(v: string) => 改(x.key, { dayKind: v })} />
          </div>
          <div className="stg-acts">
            <Checkbox checked={x.beforeShip} onChange={(e) => 改(x.key, { beforeShip: e.target.checked })}>发货前要收</Checkbox>
            <Checkbox checked={x.retention} onChange={(e) => 改(x.key, { retention: e.target.checked })}>质保金</Checkbox>
            <Button type="link" size="small" danger onClick={() => { set错(null); set行们((l) => l.filter((y) => y.key !== x.key)); }}>删掉</Button>
          </div>
        </div>
      ))}
      <Button type="link" size="small" onClick={() => set行们((l) => [...l, 空行()])}>加一段</Button>
      {要原因 && <Input.TextArea aria-label="改应收日原因" placeholder="改应收日的原因" maxLength={200} autoSize={{ minRows: 2 }} value={原因} onChange={(e) => { set原因(e.target.value); set错(null); }} />}
      </ConfigProvider>
      {天待选 && <div role="status" className="muted">有一段的天数没分清工作日还是自然日，选了才能保存</div>}
      {错行(错, "表")}
      <div className="stg-acts">
        <Button disabled={成了} onClick={() => { 稿.丢掉(); 关(); }}>取消</Button>
        <Button type="primary" loading={忙 === "表"} disabled={认不出 || 天待选} onClick={存}>保存</Button>
      </div>
    </div>
  );
}

function Alloc表({ 款, 数据, 关 }: { 款: 付款阶段卡数据["回款"][number]; 数据: 付款阶段卡数据; 关: (超时?: boolean) => void }) {
  // 同一种币；分了原来 / 新加两份的，只列同一份的段
  const 分份 = 数据.段们.some((s) => s.part === "新加的");
  const 段们 = 数据.段们.filter((s) => s.currency === 款.currency && (!分份 || (s.part === "新加的") === (款.part === "新加的")));
  const [看到] = useState(() => 款.见); // 打开时库里的分法，提交时带上
  const [值, set值] = useState<Record<string, number | null>>(() => Object.fromEntries(款.冲.map((x) => [x.stageId, x.amount])));
  const [忙, set忙, 刷新] = useBusyRefresh("");
  const [错, set错] = useState<错>(null);
  const 办 = 办事(刷新, set忙, set错);
  const [成了, 办成] = useCloseWhenFresh(忙, 关);
  const 稿 = useFormDraft({ 键: `改冲抵:${款.id}:${看到}`, 值: { 值 }, 带回: (v) => v.值 && set值(v.值) });
  const 分法 = 段们.flatMap((s) => (值[s.id] ? [{ stageId: s.id, amount: 值[s.id]! }] : []));
  const 交 = (处: string, x: typeof 分法) => 办(处, () => 改冲抵Action(款.id, x, 看到), () => { 稿.存好了(); 办成(); });
  return (
    <div data-testid="alloc-form">
      {稿.提示}
      <ConfigProvider componentDisabled={成了 || !!忙}>
      {段们.map((s) => (
        <div className="stg-grid" key={s.id}>
          <div className="stg-wide"><行头 名={s.name} 格={[金额(s.amount, s.currency)]} /></div>
          <AmountInput 原因在格下 aria-label={`冲到${s.name}`} placeholder="冲多少" min={0} precision={2} currency={款.currency} value={值[s.id] ?? null} onChange={(v) => { set错(null); set值((d) => ({ ...d, [s.id]: v })); }} />
        </div>
      ))}
      </ConfigProvider>
      {错行(错, "冲")}
      <div className="stg-acts">
        <Button disabled={成了} onClick={() => { 稿.丢掉(); 关(); }}>取消</Button>
        <Button loading={忙 === "自动"} disabled={!!忙 && 忙 !== "自动"} onClick={() => 交("自动", [])}>交回自动冲</Button>
        <Button type="primary" loading={忙 === "冲"} disabled={!分法.length || 分法.some((x) => 金额认不出(x.amount)) || (!!忙 && 忙 !== "冲")} onClick={() => 交("冲", 分法)}>保存</Button>
      </div>
      {错行(错, "自动")}
    </div>
  );
}

function StageCard({ projectId, 数据 }: { projectId: string; 数据: 付款阶段卡数据 }) {
  useLinkFocus(付款阶段落点, projectId, (u) => 指着(u, 付款阶段落点)); // 「付款阶段没调好」的消息点进来
  const [编, set编] = useState(false);
  // 打开时的那笔、那份可退另存一份：被拒后照样刷新，数里没了框和原话也不能跟着没
  const [冲, set冲] = useState<付款阶段卡数据["回款"][number] | null>(null);
  const [忙, set忙, 刷新] = useBusyRefresh("");
  const [错, set错] = useState<错>(null);
  const [问退, set问退] = useState<(NonNullable<付款阶段卡数据["退款"]> & { 币: string }) | null>(null);
  const 办 = 办事(刷新, set忙, set错);
  const { 段们, 不自动判 } = 数据;
  const [初, set初] = useState<带来的段[] | null>(null);
  // 框等超时收掉时页面上还是这份旧数：新数一到，这句话自己没了
  const [旧数, set旧数] = useState<付款阶段卡数据 | null>(null);
  const [带话, set带话] = useState<string | null>(null);
  const 卡 = useRef<HTMLDivElement>(null);
  useEffect(() => {
    接口们.set(projectId, (行们) => {
      const 话 = !数据.能改 ? "你不能改付款阶段" : 段们.length ? "已有付款阶段，请自己核对" : 编 ? "付款阶段正在编辑，先保存或取消" : null;
      set带话(话);
      if (!话) { set初(行们); set编(true); }
      if (卡.current) 展开并滚(卡.current, "nearest");
    });
    return () => { 接口们.delete(projectId); };
  }, [projectId, 数据.能改, 段们.length, 编]);
  const 段名 = (id: string) => 段们.find((s) => s.id === id)?.name ?? "—";
  const 回款行 = 冲 && !数据.回款.some((r) => r.id === 冲.id) ? [...数据.回款, 冲] : 数据.回款;
  return (
    <Card id={付款阶段落点} size="small" title="付款阶段" className="stg-card" data-testid="stage-card"
      extra={数据.能改 && !编 && 段们.length > 0 && <Button type="link" size="small" onClick={() => set编(true)}>编辑</Button>}>
      {数据.旧开票 && <div className="stg-line muted" data-testid="stage-old-invoice">旧登记：已开票 {金额(数据.旧开票.金额, 数据.旧开票.币种)}，没有发票明细</div>}
      <div ref={卡}>{带话 && <div role="status">{带话}</div>}</div>
      {编 ? <Stage表 projectId={projectId} 数据={数据} 初={初} 关={(超时) => { set编(false); set初(null); if (超时) set旧数(数据); }} /> : (
        <>
          {段们.map((s) => (
            <div className="stg-item" key={s.id}>
              <行头 名={s.name} 格={[`${金额(s.amount, s.currency)}${s.percent != null ? `（${s.percent}%）` : ""}`, s.到账 ? 到账话[s.到账] : "—", ...(数据.旧开票 ? [] : [s.开票 ? 开票话[s.开票] : "开票 —"])]} />
              <div className="stg-line muted">{[`应收 ${s.dueDate ?? "—"}`, `已冲 ${金额(s.手续费 ? Math.round((s.已冲 - s.手续费) * 100) / 100 : s.已冲, s.currency)}`, s.手续费 && `手续费 ${金额(s.手续费, s.currency)}`, 触发话(s), s.beforeShip && "发货前要收", s.retention && "质保金"].filter(Boolean).join(" · ")}</div>
            </div>
          ))}
          {!段们.length && (
            <>
              {数据.老单 && <div className="muted">没有付款阶段，补录后才提醒</div>}
              {数据.能改 && <div className="stg-acts"><Button size="small" onClick={() => set编(true)}>{数据.老单 ? "补付款阶段" : "添加付款阶段"}</Button></div>}
            </>
          )}
        </>
      )}
      {旧数 === 数据 && <div role="status">已保存，页面还没换成新数，请刷新页面</div>}
      {数据.追加款欠.map((话) => <div key={话}>{话}</div>)}
      {数据.提示 && <div role="status">{数据.提示}</div>}
      {不自动判 && (
        <div className="stg-part">
          <div>{不自动判.话}</div>
          <div className="stg-line muted">{[`应收 ${金额(不自动判.应收, 不自动判.结算币种)}`, ...不自动判.已收.map((x) => `已收 ${金额(x.金额, x.币种)}`), 不自动判.历史已收].filter(Boolean).join(" · ")}</div>
        </div>
      )}
      {数据.币们.map((b) => (b.多收 || 问退?.币 === b.币种 || 错?.处 === `抵${b.币种}`) && (
        <div className="stg-part" key={b.币种} data-testid="stage-surplus">
          {b.多收 && <div className="stg-line">多收 {金额(b.多收.金额, b.币种)}{b.多收.折算 && `（折 ${金额(b.多收.折算.金额, b.多收.折算.币种)}）`} · 待财务处理</div>}
          {b.合同付足 && <div className="stg-line muted">{付足话(b.合同付足, b.币种)}</div>}
          {数据.能选多收 && (() => {
            const 可退 = 数据.退款?.可退.filter((x) => x.currency === b.币种) ?? [];
            const 单 = 问退?.币 === b.币种 ? (可退.length ? { 可退, 变更们: 数据.退款!.变更们 } : 问退) : null;
            return 单 ? (
              <div data-testid="stage-refund">
                <RefundForm projectId={projectId} 可退={单.可退} 合同付足={数据.退款?.合同付足} 变更们={单.变更们} 草稿键={`退款登记:${projectId}:${b.币种}`} 关={() => set问退(null)} />
              </div>
            ) : b.多收 && (
              <div className="stg-acts">
                <Button size="small" loading={忙 === `抵${b.币种}`} onClick={() => 办(`抵${b.币种}`, () => 转抵多收(projectId, b.币种))}>转去抵原来的</Button>
                {可退.length > 0 && <Button size="small" onClick={() => { set错(null); set问退({ 币: b.币种, 可退, 变更们: 数据.退款!.变更们, 合同付足: 数据.退款!.合同付足 }); }}>退款</Button>}
              </div>
            );
          })()}
          {错行(错, `抵${b.币种}`)}
        </div>
      ))}
      {!编 && 回款行.length > 0 && (段们.length > 0 || 冲) && (
        <div className="stg-part">
          {回款行.map((r) => (
            <div className="stg-item" key={r.id} data-testid="stage-payment">
              <div className="stg-line">{r.日} 回款 {金额(r.amount, r.currency)}</div>
              <div className="stg-line muted">{[
                r.冲.length > 0 && `冲到 ${r.冲.map((x) => `${段名(x.stageId)} ${金额(x.amount, r.currency)}`).join("、")}`,
                r.已退 > 0 && `已退 ${金额(r.已退, r.currency)}`,
                r.没冲到 > 0 && `没冲到段 ${金额(r.没冲到, r.currency)}${数据.币们.some((b) => b.币种 === r.currency && b.多收) ? "（算在上面的多收里）" : ""}`,
              ].filter(Boolean).join(" · ") || "—"}</div>
              {冲?.id === r.id ? <Alloc表 款={r} 数据={数据} 关={(超时) => { set冲(null); if (超时) set旧数(数据); }} />
                : 数据.能冲 && <div className="stg-acts"><Button size="small" onClick={() => set冲(r)}>改冲抵</Button></div>}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

/** 看别人视角时收起写入钮，看的内容不变 */
export default 看别人时收(StageCard, ({ 数据 }) => ({ 数据: { ...数据, 能改: false, 能选多收: false, 能冲: false } }));
