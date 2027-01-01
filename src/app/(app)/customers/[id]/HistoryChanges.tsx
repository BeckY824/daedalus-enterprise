"use client";

/**
 * 客户详情「历史变更」（11-24，用户审过原型 原型-历史变更-20261124.html，入口选「B 小方框」）。
 *
 * 入口：客户名下「状态 · 客户来源」那一行末尾一个小方框「🕘 历史变更 N · 最近」，N = 我看得到的客户 + 项目变更条数（页面给好，一句 SQL）。
 * 点开是弹窗：电脑居中、手机从底部升起；Esc 关、焦点回入口。打开时才取数（history-actions.ts），每页 30 条，「更早的」往下接。
 *   - 客户：建档一格 + 按天倒序的变更，类型筛选（全部 / 负责人 / 状态 / 资料修改 / 同号录入），系统批量修正同一天同一批折一行、点开看明细
 *   - 项目：我看得到的项目一节一节（当前打开的项目默认展开），各自建档一格 + 变更；看不到的只写个数
 * 原来项目区右栏「项目进程变更」卡、卡里「客户状态」一段、没项目时左栏的状态留痕，都挪到这里
 */
import { useViewAs } from "@/components/ViewAsContext";
import "./history-changes.css";
import "@/components/customer/merge.css";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, Drawer, Grid, Modal } from "antd";
import { useRouter } from "next/navigation";
import { useConsequence } from "@/components/ConsequenceDialog";
import { ClockCircleOutlined, DownOutlined, RightOutlined } from "@/components/icons";
import { dayjs, fmtDateTime, smartTime } from "@/lib/utils";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 历史筛选们, type 历史筛选, type 历史行, type 历史事件, type 历史游标, type 建档格, type 项目概要, type 历史摘要 } from "@/lib/biz-core/history-types";
import { 读客户历史, 读项目历史, 读项目历史们 } from "./history-actions";
import { 问为什么 } from "./history-why-actions";
import { 同事项目区, type 同事项目行 } from "./ColleagueProjectRows";
import { 并进来的合并单, 撤回合并单, 项目合并单们, 撤回项目合并单, type 合并单一条 } from "@/actions/merge-actions";
import type { 项目合并单一条 } from "@/lib/enterprise/project-merge";
import { 项目合并撤回后果, 撤回结果话, type 撤回结果 } from "@/components/customer/project-merge-undo";
import SegTabs from "@/components/SegTabs";
import { 记一次使用 } from "@/lib/use-count-client";
import { useCloseFocus } from "@/lib/close-focus";

const 读不到话 = "没读到历史变更，请稍后再试";
/** 只用来认「水合完了没有」（同 CustomersView 已水合）：入口上的「· 最近」是相对时间，按浏览器的钟算，服务端和首帧不画，免得水合对不上 */
const 无订阅 = () => () => {};

type Props = { customerId: string; 摘要: 历史摘要; 当前项目: string | null; 客户名: string };

export default function HistoryChanges({ customerId, 摘要, 当前项目, 客户名 }: Props) {
  const 屏 = Grid.useBreakpoint();
  // md 还没算出来（首屏）按电脑；≤767 从底部升起
  const 手机 = 屏.md === false;
  const [开, set开] = useState(false);
  const 钮 = useRef<HTMLButtonElement>(null);
  const 条数 = 摘要.客户 + 摘要.项目;
  const 已水合 = useSyncExternalStore(无订阅, () => true, () => false);
  const 最近 = 已水合 && 摘要.最近 ? smartTime(摘要.最近) : null;
  // 关掉焦点回入口：antd 6 的 Drawer 带 destroyOnHidden 时不回 afterOpenChange，焦点会掉到 body 上，所以关的那一下记一笔、渲染后自己放回
  const 刚关 = useRef(false);
  const 关 = () => { 刚关.current = true; set开(false); };
  const 焦 = useCloseFocus(开);
  const 回焦点 = () => { if (焦.可还) 钮.current?.focus(); };
  useEffect(() => {
    if (开 || !刚关.current) return;
    刚关.current = false;
    钮.current?.focus();
  }, [开]);
  const 标题 = (
    <span className="hist-title">
      <span className="hist-title-t" id="hist-title">历史变更</span>
      {客户名 && <span className="hist-title-who" title={客户名}>{客户名}</span>}
    </span>
  );
  const 身 = 开 ? <HistoryBody customerId={customerId} 摘要={摘要} 当前项目={当前项目} 能问为什么={!手机} /> : null;
  return (
    <>
      <button
        ref={钮}
        type="button"
        className="hist-entry"
        data-testid="history-entry"
        aria-haspopup="dialog"
        aria-expanded={开}
        aria-label={`历史变更，共 ${条数} 条${最近 ? `，最近一条 ${最近}` : ""}`}
        title={!摘要.最近 ? "还没有变更记录" : 已水合 ? `最近一条：${fmtDateTime(摘要.最近)}` : undefined}
        onClick={() => { set开(true); 记一次使用("cust-history"); }}
      >
        <ClockCircleOutlined className="hist-entry-i" aria-hidden />
        <span className="hist-entry-l">历史变更</span>
        {条数 > 0 && <span className="hist-entry-n">{条数}</span>}
        {最近 && <span className="hist-entry-ago">· {最近}</span>}
      </button>
      {手机 ? (
        <Drawer open={开} placement="bottom" height="auto" onClose={关} title={标题} rootClassName={`hist-sheet ${焦.类}`} focusable={{ focusTriggerAfterClose: 焦.可还 }} destroyOnHidden>
          {身}
        </Drawer>
      ) : (
        <Modal open={开} onCancel={关} footer={null} width={760} title={标题} className="hist-modal" rootClassName={焦.类} focusable={{ focusTriggerAfterClose: 焦.可还 }} destroyOnHidden afterClose={回焦点}>
          {身}
        </Modal>
      )}
    </>
  );
}

/* ---------------------------------------------------------------- 弹窗里面 */

/** 「为什么？」（T-0205，只电脑端弹窗有；手机端、首页 AI 不加，理由见 PR）：服务端按看的人裁剪脱敏后讲，失败退回模板句 */
function WhyBox({ customerId }: { customerId: string }) {
  const [忙, set忙] = useState(false);
  const [话, set话] = useState<string | null>(null);
  const 问 = async () => {
    set忙(true);
    try {
      const r = await 问为什么(customerId);
      set话(r.ok ? r.文 : r.error);
    } catch (e) {
      set话(动作出错话(e, "暂时讲不了，请稍后再试"));
    } finally { set忙(false); }
  };
  return (
    <div className="hist-why" data-testid="history-why">
      <Button size="small" onClick={问} loading={忙} data-testid="history-why-btn">为什么？</Button>
      {话 && <p className="hist-why-t" role="status" data-testid="history-why-text">{话}</p>}
    </div>
  );
}

function HistoryBody({ customerId, 摘要, 当前项目, 能问为什么 }: Omit<Props, "客户名"> & { 能问为什么: boolean }) {
  const [页签, set页签] = useState<"客户" | "项目">("客户");
  const [看过项目, set看过项目] = useState(false);
  const 切 = (t: "客户" | "项目") => { set页签(t); if (t === "项目") set看过项目(true); };
  return (
    <div className="hist-body">
      {能问为什么 && <WhyBox customerId={customerId} />}
      <SegTabs className="hist-seg" ariaLabel="历史变更分块" value={页签} onChange={切} options={(["客户", "项目"] as const).map((t) => ({ value: t, id: `hist-tab-${t}`, controls: `hist-panel-${t}`, label: <>{t}<span className="hist-seg-c">{t === "客户" ? 摘要.客户 : `${摘要.项目数} 个`}</span></> }))} />
      <div id="hist-panel-客户" role="tabpanel" aria-labelledby="hist-tab-客户" hidden={页签 !== "客户"} className="hist-panel">
        <CustomerPanel customerId={customerId} 有状态={摘要.状态} />
      </div>
      {看过项目 && (
        <div id="hist-panel-项目" role="tabpanel" aria-labelledby="hist-tab-项目" hidden={页签 !== "项目"} className="hist-panel">
          <ProjectsPanel customerId={customerId} 当前项目={当前项目} />
        </div>
      )}
    </div>
  );
}

/** 翻页接上：上一页最后几组和这一页开头同一天同一批的批量修正并成一组 */
function 接上(旧: 历史行[], 新: 历史行[]): 历史行[] {
  const 出 = [...旧];
  for (const r of 新) {
    const 同 = r.种 === "批量" ? 出.findIndex((x) => x.种 === "批量" && x.键 === r.键) : -1;
    if (同 >= 0) {
      const g = 出[同] as Extract<历史行, { 种: "批量" }>;
      出[同] = { ...g, 事件们: [...g.事件们, ...(r as Extract<历史行, { 种: "批量" }>).事件们] };
    } else 出.push(r);
  }
  return 出;
}

type 一列 = { 建档: 建档格 | null; 行们: 历史行[]; 更早: 历史游标 | null };

function CustomerPanel({ customerId, 有状态 }: { customerId: string; 有状态: boolean }) {
  const [筛, set筛] = useState<历史筛选>("全部");
  const [数据, set数据] = useState<一列 | null>(null);
  // 打开就在取第一页：一开始就是忙的
  const [忙, set忙] = useState(true);
  const [错, set错] = useState<string | null>(null);
  // 快速换筛选时只认最后一次的回包
  const 第几次 = useRef(0);
  // 合并单（11-25）：和第一页一起取，两样都回来才一起画（BornCell、时间线不会被后到的合并单往下顶）；没读到写一行，不静默当没有
  const [合并单, set合并单] = useState<合并单一条[] | null>(null);
  const [合并错, set合并错] = useState(false);
  useEffect(() => {
    let 还在 = true;
    并进来的合并单(customerId).then((r) => { if (还在) set合并单(r); }).catch(() => { if (还在) { set合并错(true); set合并单([]); } });
    return () => { 还在 = false; };
  }, [customerId]);
  /** 合并单还在取：时间线先摆「正在读取…」，免得先画出来再被顶 */
  const 画 = 合并单 ? 数据 : null;
  /** 原筛 = 换筛选前那个：这次没取成就把「筛」退回去（列表还是原来那一类的），再报没取成 */
  const 取 = useCallback(async (这筛: 历史筛选, 游标: 历史游标 | null, 原筛?: 历史筛选) => {
    const 次 = ++第几次.current;
    const 没取成 = (话: string) => {
      if (原筛) { set筛(原筛); set错(`没换成「${这筛}」，还是看「${原筛}」：${话}`); }
      else set错(话);
    };
    try {
      const r = await 读客户历史(customerId, 这筛, 游标);
      if (次 !== 第几次.current) return;
      if (!r.ok) { 没取成(r.error); return; }
      set数据((旧) => (游标 && 旧 ? { 建档: 旧.建档, 行们: 接上(旧.行们, r.行们), 更早: r.更早 } : { 建档: r.建档 ?? 旧?.建档 ?? null, 行们: r.行们, 更早: r.更早 }));
    } catch (e) {
      if (次 === 第几次.current) 没取成(动作出错话(e, 读不到话));
    } finally {
      if (次 === 第几次.current) set忙(false);
    }
  }, [customerId]);
  // 打开时取第一页（「全部」）；之后换筛选、往下翻都在点的那一下取
  useEffect(() => {
    const 次 = ++第几次.current;
    读客户历史(customerId, "全部", null).then((r) => {
      if (次 !== 第几次.current) return;
      if (!r.ok) set错(r.error);
      else set数据({ 建档: r.建档, 行们: r.行们, 更早: r.更早 });
      set忙(false);
    }).catch((e) => {
      if (次 !== 第几次.current) return;
      set错(动作出错话(e, 读不到话));
      set忙(false);
    });
  }, [customerId]);
  const 换筛 = (t: 历史筛选) => {
    if (t === 筛) return;
    const 原 = 筛;
    set筛(t); set忙(true); set错(null);
    void 取(t, null, 原);
  };
  const 往下 = () => {
    if (!数据?.更早) return;
    set忙(true); set错(null);
    void 取(筛, 数据.更早);
  };
  return (
    <>
      {画?.建档 && <BornCell 格={画.建档} />}
      <div className="hist-flt" role="group" aria-label="按类型看">
        {历史筛选们.filter((t) => 有状态 || t !== "状态").map((t) => (
          <button key={t} type="button" aria-pressed={筛 === t} onClick={() => 换筛(t)}>{t}</button>
        ))}
      </div>
      {合并错 && <p role="alert" className="hist-err" data-testid="merge-orders-err">合并单没读到，请稍后再试</p>}
      {合并单 && 合并单.length > 0 && <MergeOrders 们={合并单} set们={set合并单} />}
      <Timeline 数据={画} 忙={忙} 错={合并单 ? 错 : null} 空话={筛 === "全部" ? "还没有变更记录" : "这一类还没有变更"} 更早={往下} />
    </>
  );
}

function ProjectsPanel({ customerId, 当前项目 }: { customerId: string; 当前项目: string | null }) {
  const [概要, set概要] = useState<{ 项目们: 项目概要[]; 看不到: number; 同事项目行?: 同事项目行[]; 同事项目共?: number } | null>(null);
  const [各, set各] = useState<Record<string, 一列>>({});
  const [开着, set开着] = useState<Set<string>>(new Set());
  const [忙于, set忙于] = useState<Set<string>>(new Set());
  const [错, set错] = useState<string | null>(null);
  const [项目错, set项目错] = useState<Record<string, string>>({});
  // 项目合并单（第二批 2a）：展开那一节时和第一页一起取（并进来的、并出去的，两个项目各自那一节都列这一张）；没读到写一行
  const [单们, set单们] = useState<Record<string, 项目合并单一条[]>>({});
  const [单错, set单错] = useState<Record<string, true>>({});
  const 取单 = useCallback((id: string) => {
    项目合并单们(id).then((r) => set单们((m) => ({ ...m, [id]: r })))
      .catch(() => { set单错((m) => ({ ...m, [id]: true })); set单们((m) => ({ ...m, [id]: [] })); });
  }, []);
  useEffect(() => {
    let 还在 = true;
    读项目历史们(customerId, 当前项目).then((r) => {
      if (!还在) return;
      if (!r.ok) { set错(r.error); return; }
      set概要({ 项目们: r.项目们, 看不到: r.看不到, 同事项目行: r.同事项目行, 同事项目共: r.同事项目共 });
      if (r.展开) {
        const { id, ...列 } = r.展开;
        set各({ [id]: 列 });
        set开着(new Set([id]));
        取单(id);
      }
    }).catch((e) => { if (还在) set错(动作出错话(e, 读不到话)); });
    return () => { 还在 = false; };
  }, [customerId, 当前项目, 取单]);
  /** 撤了一张：两个项目那一节里的同一张一起改成已撤回（不再给按钮） */
  const 撤了单 = (id: string) => set单们((m) => Object.fromEntries(Object.entries(m).map(([k, xs]) => [k, xs.map((y) => (y.id === id ? { ...y, status: "已撤回", 能撤: false, 不能撤因: undefined } : y))])));
  const 取 = async (id: string, 游标: 历史游标 | null) => {
    set忙于((s) => new Set(s).add(id));
    set项目错((m) => { const { [id]: _, ...余 } = m; return 余; });
    try {
      const r = await 读项目历史(customerId, id, 游标);
      if (!r.ok) { set项目错((m) => ({ ...m, [id]: r.error })); return; }
      set各((m) => {
        const 旧 = m[id];
        return { ...m, [id]: 游标 && 旧 ? { 建档: 旧.建档, 行们: 接上(旧.行们, r.行们), 更早: r.更早 } : { 建档: r.建档, 行们: r.行们, 更早: r.更早 } };
      });
    } catch (e) {
      set项目错((m) => ({ ...m, [id]: 动作出错话(e, 读不到话) }));
    } finally {
      set忙于((s) => { const n = new Set(s); n.delete(id); return n; });
    }
  };
  const 切 = (id: string) => {
    const 开 = !开着.has(id);
    set开着((s) => { const n = new Set(s); if (开) n.add(id); else n.delete(id); return n; });
    if (开 && !各[id] && !忙于.has(id)) void 取(id, null);
    if (开 && !单们[id]) 取单(id);
  };
  if (错) return <p role="alert" className="hist-err">{错}</p>;
  if (!概要) return <p className="hist-empty" aria-live="polite">正在读取…</p>;
  return (
    <>
      {概要.项目们.length === 0 && !概要.看不到 && !概要.同事项目行?.length && <p className="hist-empty">这位客户名下还没有项目</p>}
      {概要.项目们.map((p) => {
        const 开 = 开着.has(p.id);
        // 合并单还在取：时间线先摆「正在读取…」，回来一起画（同客户块，不先画再被顶）
        const 列 = 单们[p.id] ? 各[p.id] : undefined;
        return (
          <section key={p.id} className="hist-sec" data-open={开} data-testid="history-project">
            <button type="button" className="hist-sec-h" aria-expanded={开} aria-controls={`hist-sec-${p.id}`} onClick={() => 切(p.id)}>
              <span className="hist-sec-n" title={p.名}>{p.名}</span>
              <span className="hist-sec-sub" title={p.阶段}>{p.阶段}{p.id === 当前项目 ? " · 当前项目" : ""}</span>
              {!p.只给名 && <span className="hist-sec-c">{p.条数} 条</span>}
              {开 ? <DownOutlined className="hist-car" aria-hidden /> : <RightOutlined className="hist-car" aria-hidden />}
            </button>
            {开 && (
              <div className="hist-sec-b" id={`hist-sec-${p.id}`}>
                {列?.建档 && <BornCell 格={列.建档} />}
                {单错[p.id] && <p role="alert" className="hist-err" data-testid="pmerge-orders-err">合并单没读到，请稍后再试</p>}
                {(单们[p.id]?.length ?? 0) > 0 && <ProjectMergeOrders 们={单们[p.id]} 撤了={撤了单} />}
                <Timeline 数据={列 ?? null} 忙={忙于.has(p.id)} 错={单们[p.id] ? 项目错[p.id] ?? null : null} 空话={p.只给名 ? "别业务线公海的项目，变更不显示" : "这个项目还没有变更"} 更早={() => 列?.更早 && void 取(p.id, 列.更早)} />
              </div>
            )}
          </section>
        );
      })}
      {概要.同事项目行?.length ? (
        <div className="hist-colleague" data-testid="history-colleague">
          <p className="hist-lock">同事的项目，只看，变更不显示：</p>
          <同事项目区 们={概要.同事项目行} 共={概要.同事项目共} />
        </div>
      ) : 概要.看不到 > 0 && <p className="hist-lock" data-testid="history-hidden">还有 {概要.看不到} 个同事在推的项目你看不到，变更不显示。</p>}
    </>
  );
}

/** 撤回按钮 / 后果框确认键：合并客户的叫「撤回合并」，单独合成联系人的叫「撤回合成」 */
const 撤钮 = (m: 合并单一条) => (m.kind === "联系人" ? "撤回合成" : "撤回合并");

/**
 * 合并单（合并客户第一批，11-25）：并进这位客户的（「NO.xxxxx「B」并入这位客户」）、这位客户名下单独合成的联系人，
 * 30 天内能撤的（merge-actions 并进来的合并单 能撤，和服务端拦法对齐）给「撤回合并」/「撤回合成」；撤回结果写在那一张下面：留下几条没还原、各是为什么。
 * 数据由 CustomerPanel 和第一页一起取好递进来；没有合并单整块不摆
 */
function MergeOrders({ 们, set们 }: { 们: 合并单一条[]; set们: React.Dispatch<React.SetStateAction<合并单一条[] | null>> }) {
  const 视图中 = useViewAs();
  const router = useRouter();
  const [问后果, 后果框] = useConsequence();
  const [结果, set结果] = useState<Record<string, { 没还原: { 类: string; 原因: string }[]; 提示?: string }>>({});
  const 题 = (m: 合并单一条) => (m.kind === "联系人" ? `联系人「${m.从}」合成进「${m.到 ?? ""}」` : `${m.编号 ?? ""}「${m.从}」并入这位客户`);
  const 撤 = (m: 合并单一条) => void 问后果({
    题: m.kind === "联系人" ? `撤回合成：拆回「${m.从}」？` : `撤回合并：把「${m.从}」拆回去？`,
    宽: 480,
    危: false,
    是: 撤钮(m),
    后果: m.kind === "联系人"
      ? [
          { 标: "拆回", 话: `「${m.从}」从回收站回来，合成时收过去的号码、沟通、名片分回给他`, 级: "警" },
          { 标: "留着", 话: "合成之后又改过的那几条对不上，留在原处不动，撤完列出来" },
        ]
      : [
          { 标: "拆回", 话: `「${m.从}」从回收站回来，合并时挪过来的联系人、项目、沟通回到他名下`, 级: "警" },
          { 标: "留着", 话: "合并之后在这位客户本身上新记的沟通、新建的项目不跟着走（记在挪回去的项目、联系人上的跟着回）；之后又改过的对不上，留下不动，撤完列出来" },
          { 标: "不变", 话: "挪过来的项目后来换了负责人或结束了的，照样回去，负责人、结局不动" },
        ],
    做: async () => {
      const r = await 撤回合并单(m.id);
      if (!r.ok) return r;
      set结果((x) => ({ ...x, [m.id]: { 没还原: r.没还原, ...(r.提示 ? { 提示: r.提示 } : {}) } }));
      set们((xs) => xs?.map((y) => (y.id === m.id ? { ...y, status: "已撤回", 能撤: false } : y)) ?? xs);
      router.refresh();
    },
  });
  return (
    <>
      <ul className="mrg-orders" aria-label="合并单" data-testid="merge-orders">
        {们.map((m) => {
          // 刚撤的用这次的结果；刷新后读合并单里存的（undoLeft）
          const 撤了 = 结果[m.id] ?? (m.status === "已撤回" && m.没还原 ? { 没还原: m.没还原, 提示: m.提示 } : null);
          const 先话 = 撤了?.提示 ? `${撤了.提示}；` : "";
          return (
            <li key={m.id} className={`mrg-order${m.status === "已撤回" ? " is-undone" : ""}`} data-testid="merge-order">
              <div className="mrg-order-h">
                <span className="mrg-order-k">{m.kind === "联系人" ? "合成" : "合并"}</span>
                <span className="mrg-order-t" title={题(m)}>{题(m)}</span>
                <span className="mrg-order-s" title={fmtDateTime(m.at)}>{m.status === "已撤回" ? "已撤回" : smartTime(m.at)}</span>
                {!视图中 && m.能撤 && <Button size="small" onClick={() => 撤(m)} data-testid="merge-undo">{撤钮(m)}</Button>}
              </div>
              {m.被并备注 && <p className="mrg-note mrg-order-remark" title={m.被并备注} data-testid="merge-from-remark">并进来那家的备注（没合进来）：{m.被并备注}</p>}
              {撤了 && (
                撤了.没还原.length === 0
                  ? <p className="mrg-note" role="status">已撤回，{先话}全部还原了</p>
                  : (
                    <>
                      <p className="mrg-note" role="status">已撤回；{先话}留下 {撤了.没还原.length} 条没还原：</p>
                      <ul className="mrg-left" data-testid="merge-undo-left">
                        {撤了.没还原.map((x, i) => <li key={i}>{x.类}：{x.原因}</li>)}
                      </ul>
                    </>
                  )
              )}
            </li>
          );
        })}
      </ul>
      {后果框}
    </>
  );
}

/**
 * 项目合并单（第二批 2a）：这个项目并入了别的（「并入「A」」）、别的并进这个（「「B」并入这个项目」），两个项目各自那一节都列；
 * 30 天内能撤的（merge-actions 项目合并单们 能撤，和服务端拦法对齐）给「撤回合并」，已合并但不能撤的写原因（过了 30 天、不是合并的人……）；
 * 撤回结果写在那一张下面（同第一批）。刷新后读合并单里存的没还原
 */
function ProjectMergeOrders({ 们, 撤了: 撤了单 }: { 们: 项目合并单一条[]; 撤了: (id: string) => void }) {
  const 视图中 = useViewAs();
  const router = useRouter();
  const [问后果, 后果框] = useConsequence();
  const [结果, set结果] = useState<Record<string, 撤回结果>>({});
  const 题 = (m: 项目合并单一条) => (m.方向 === "并出去" ? `并入「${m.到}」` : `「${m.从}」并入这个项目`);
  const 撤 = (m: 项目合并单一条) => void 问后果(项目合并撤回后果(m.从, m.到, async () => {
    const r = await 撤回项目合并单(m.id);
    if (!r.ok) return r;
    set结果((x) => ({ ...x, [m.id]: { 没还原: r.没还原.map((y) => ({ 类: y.类, 原因: y.原因 })) } }));
    撤了单(m.id);
    router.refresh();
  }));
  return (
    <>
      <ul className="mrg-orders" aria-label="项目合并单" data-testid="pmerge-orders">
        {们.map((m) => {
          const 撤了 = 结果[m.id] ?? (m.status === "已撤回" && m.没还原 ? { 没还原: m.没还原 } : null);
          const 全题 = `${题(m)}（${m.谁 ? `${m.谁} ` : ""}${fmtDateTime(m.at)}）`;
          return (
            <li key={m.id} className={`mrg-order${m.status === "已撤回" ? " is-undone" : ""}`} data-testid="pmerge-order">
              <div className="mrg-order-h">
                <span className="mrg-order-k">合并</span>
                <span className="mrg-order-t" title={全题}>{题(m)}</span>
                <span className="mrg-order-s" title={fmtDateTime(m.at)}>{m.status === "已撤回" ? "已撤回" : smartTime(m.at)}</span>
                {!视图中 && m.能撤 && <Button size="small" onClick={() => 撤(m)} data-testid="pmerge-undo">撤回合并</Button>}
              </div>
              {m.status === "已合并" && !m.能撤 && m.不能撤因 && <p className="mrg-note mrg-order-why" title={m.不能撤因} data-testid="pmerge-why">{m.不能撤因}</p>}
              {撤了 && 撤回结果话({ r: 撤了 })}
            </li>
          );
        })}
      </ul>
      {后果框}
    </>
  );
}

function BornCell({ 格 }: { 格: 建档格 }) {
  const 行们 = [{ 键: "建档时间", 值: fmtDateTime(格.时间) }, ...格.行们];
  return (
    <div className="hist-born-w">
      <p className="hist-born-t">建档</p>
      <dl className="hist-born">
        {行们.map((r) => (
          <div key={r.键} className="hist-born-r">
            <dt>{r.键}</dt>
            <dd title={r.值}>{r.值}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/** 某一天的叫法：今天 / 昨天 / 11 月 22 日 / 跨年带年份（同全站相对时间写法） */
function 日标(at: string): string {
  const t = dayjs(at), now = dayjs();
  if (t.isSame(now, "day")) return "今天";
  if (t.isSame(now.subtract(1, "day"), "day")) return "昨天";
  return t.isSame(now, "year") ? t.format("M 月 D 日") : t.format("YYYY 年 M 月 D 日");
}
const 标色: Record<string, string> = { 负责人: "own", 公海: "own", 分配方式: "own", 转让: "own", 领取: "own", 状态: "st", 节点: "node", 线索验证: "node" };

function Timeline({ 数据, 忙, 错, 空话, 更早 }: { 数据: 一列 | null; 忙: boolean; 错: string | null; 空话: string; 更早: () => void }) {
  const [开的批, set开的批] = useState<Set<string>>(new Set());
  if (!数据) return 错 ? <p role="alert" className="hist-err">{错}</p> : <p className="hist-empty" aria-live="polite">正在读取…</p>;
  let 上一天 = "";
  const 块: React.ReactNode[] = [];
  for (const r of 数据.行们) {
    const at = r.种 === "事件" ? r.事件.at : r.事件们[0].at;
    const 天 = dayjs(at).format("YYYY-MM-DD");
    if (天 !== 上一天) { 块.push(<p key={`d-${天}-${块.length}`} className="hist-day">{日标(at)}</p>); 上一天 = 天; }
    if (r.种 === "事件") { 块.push(<EventRow key={r.事件.id} e={r.事件} />); continue; }
    const 开 = 开的批.has(r.键);
    const 话 = `系统批量修正 ${r.事件们.length} 处：${r.说明}`;
    块.push(
      <div key={`b-${r.键}`} className="hist-fold-w">
        <button type="button" className="hist-fold" aria-expanded={开} title={话} data-testid="history-batch"
          onClick={() => set开的批((s) => { const n = new Set(s); if (开) n.delete(r.键); else n.add(r.键); return n; })}>
          {开 ? <DownOutlined className="hist-car" aria-hidden /> : <RightOutlined className="hist-car" aria-hidden />}
          <span className="hist-fold-t">{话}</span>
        </button>
        {开 && <div className="hist-fold-b">{r.事件们.map((e) => <EventRow key={e.id} e={e} />)}</div>}
      </div>,
    );
  }
  return (
    <div className="hist-tl">
      {块.length ? 块 : !忙 && !错 && <p className="hist-empty">{空话}</p>}
      {错 && <p role="alert" className="hist-err">{错}</p>}
      {数据.更早 && (
        <button type="button" className="hist-more" disabled={忙} onClick={更早}>{忙 ? "正在读取…" : "更早的"} {!忙 && <DownOutlined aria-hidden />}</button>
      )}
    </div>
  );
}

function EventRow({ e }: { e: 历史事件 }) {
  return (
    <div className="hist-ev" data-testid="history-event">
      <span className="hist-ev-tm" title={fmtDateTime(e.at)}>{dayjs(e.at).format("HH:mm")}</span>
      <span className={`hist-ev-k${标色[e.标] ? ` is-${标色[e.标]}` : ""}`}>{e.标}</span>
      <span className="hist-ev-w">
        <span className="hist-ev-l" title={`${e.文} · ${e.谁}`}>{e.文} <span className="hist-ev-by">· {e.谁}</span></span>
        {e.因.map((x, i) => <span key={i} className="hist-ev-why" title={x}>{x}</span>)}
      </span>
    </div>
  );
}
