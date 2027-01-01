"use client";

import { CloseOutlined } from "@/components/icons";
import { useCallback, useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { 画像建议事件名 as 事件名, 画像建议收起事件名 } from "@/lib/profile-suggest-event";
import type { 项目卡 } from "@/lib/agent/project-proposals";
import type { 卡况 } from "@/components/ProposalCard";
import { 记下建议结果, 记下回执 } from "@/lib/ai-jobs";
import type { 恢复回执 } from "@/lib/project/profile-receipts";
import { dayjs } from "@/lib/utils";
import type { 已填回执 } from "@/lib/agent/follow-autofill";
import { 画像退回事件名, type 画像退回事件 } from "@/components/profile-undo-event";
import ProfileFilledReceipt from "@/components/ProfileFilledReceipt";

const ProposalCard = dynamic(() => import("@/components/ProposalCard").catch(() => ({ default: () => null })), { ssr: false });

type 画像卡 = Extract<项目卡, { kind: "project_profile" }>;
/** 忽略（没有可撤的）之后回执留几秒再收起；确认后的回执（带撤销 / 逐项退回）不自动收，销售点「关闭」才收 */
const 回执停留毫秒 = 6_000;

/** 刷新后恢复的回执：用 × 关掉的审计号（直接填的回执记撤回号）记在这台浏览器里（localStorage），之后不再恢复。只记号，不记内容；最多留 50 个 */
const 关掉键 = "ent-profile-receipt-dismissed";
function 读关掉(): string[] {
  try { const v = JSON.parse(localStorage.getItem(关掉键) ?? "[]"); return Array.isArray(v) ? v.map(String) : []; } catch { return []; }
}
function 记关掉(审计号: string) {
  try { const 新 = [...读关掉().filter((x) => x !== 审计号), 审计号].slice(-50); localStorage.setItem(关掉键, JSON.stringify(新)); } catch { /* 存不了就算了：刷新后还会出来一次 */ }
}
/**
 * 当前页面的项目 id：企业版项目详情实际在 /customers/<客户id>?project=<项目id>（/projects/<id> 会跳过去），两种都认；
 * 新建 / 挂靠 / 交接这几个子页不是项目
 */
const 项目页 = (路径: string | null, 查询项目: string | null): string | null => {
  const m = /^\/projects\/([^/?#]+)/.exec(路径 ?? "");
  if (m) return ["new", "attach", "handover", "pre-shipped"].includes(m[1]) ? null : decodeURIComponent(m[1]);
  return /^\/customers\/[^/?#]+\/?$/.test(路径 ?? "") && 查询项目 ? 查询项目 : null;
};

/** 页面上有没有可见的弹窗（antd 弹窗，或 role=dialog 且 aria-modal）：卡里一直挂着、display:none / hidden 的「开始背调」弹窗不算（getClientRects 对 display:none 祖先和 hidden 都为空） */
function 有可见弹窗(): boolean {
  if (document.querySelector(".ant-modal-wrap:not([style*='display: none'])")) return true;
  return Array.from(document.querySelectorAll<HTMLElement>("[role='dialog'][aria-modal='true']"))
    .some((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
}

/** 焦点正在输入框 / 弹窗里：不能把它移走 */
function 焦点不能抢(el: HTMLElement): boolean {
  if (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return true;
  return !!el.closest("[role='dialog'], .ant-modal-wrap");
}

/**
 * 接 请画像建议 的信号、取建议、画 ProposalCard（卡种类 project_profile，确认只走改项目画像）。
 * 挂在 (app)/layout 里一份，项目详情和客户页共用、浮在右下（在 AI 浮标之上，手机宽度铺满）；不挂在页面组件里，页面的 UI 测试也就不用多拖一串服务端模块。
 * 取建议走 /api/profile-suggest（fetch，不是 Server Action：Server Action 在浏览器里排队，等模型那十几秒会挡住别的保存）。
 * 确认后带撤销的回执不自动收，点关闭才收；忽略 / 没有可撤的回执几秒后自动收起；跳到别的页面时已经确认 / 忽略的回执不留
 */
export default function ProfileSuggestHost() {
  const [卡们, set卡们] = useState<画像卡[]>([]);
  /** 直接填好的回执（T-0814），按沟通号；不自动收 */
  const [填们, set填们] = useState<(已填回执 & { followUpId: string })[]>([]);
  const router = useRouter();
  /** 取建议的监听只挂一次，router 经 ref 拿 */
  const 路由 = useRef(router);
  useEffect(() => { 路由.current = router; }, [router]);
  /** 新取到的建议卡出现时把焦点移进卡（直接按 Esc 能收）；刷新后恢复的回执不抢焦点 */
  const 要聚焦 = useRef(false);
  const 原焦点 = useRef<HTMLElement | null>(null);
  const 浮层 = useRef<HTMLDivElement>(null);
  const 况们 = useRef(new Map<string, 卡况["状态"]>());
  const 计时们 = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const [完们, set完们] = useState<ReadonlySet<string>>(new Set());
  /** 刷新后从操作日志恢复的回执：卡 id → 审计号 */
  const 恢复们 = useRef(new Map<string, string>());
  /** 同上，给渲染用（ref 不能在渲染里读）：卡 id → 记号 */
  const [恢复记号, set恢复记号] = useState<Readonly<Record<string, string>>>({});
  const 路径 = usePathname();
  const 当前项目 = 项目页(路径, useSearchParams()?.get("project") ?? null);
  /** 第一次画出来时的页面（路径 + 项目）：回执恢复只在这一页做（刷新 / 直接打开）；站内跳到项目页不再把回执拉回来盖住画像行的「改」 */
  const 初始页 = useRef(`${路径 ?? ""}|${当前项目 ?? ""}`);

  /** 记 = false：只清状态，不把恢复回执的审计号写进「× 关掉」记号（Esc / 点新建沟通收卡用，刷新后回执还在） */
  const 收掉 = useCallback((id: string, 选项?: { 记?: boolean }) => {
    const 审计号 = 恢复们.current.get(id);
    if (审计号) { if (选项?.记 !== false) 记关掉(审计号); 恢复们.current.delete(id); }
    const t = 计时们.current.get(id);
    if (t) clearTimeout(t);
    计时们.current.delete(id);
    况们.current.delete(id);
    set完们((cur) => { if (!cur.has(id)) return cur; const n = new Set(cur); n.delete(id); return n; });
    set卡们((cur) => cur.filter((c) => c.id !== id));
  }, []);

  useEffect(() => {
    const 控制 = new AbortController();
    const 收 = (e: Event) => {
      const d = (e as CustomEvent<{ projectId: string; followUpId: string; 仅自动填?: true }>).detail;
      if (!d) return;
      void fetch("/api/profile-suggest", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId: d.projectId, followUpId: d.followUpId, 仅自动填: d.仅自动填 }),
        signal: 控制.signal,
      })
        .then((res) => (res.ok ? (res.json() as Promise<{ 卡?: 画像卡 | null; 已填?: 已填回执 }>) : null))
        .then((r) => {
          if (r?.卡) 要聚焦.current = true;
          if (r?.卡) set卡们((cur) => [...cur.filter((c) => c.followUpId !== r.卡!.followUpId), r.卡!]);
          if (!r?.已填?.画像项.length) return;
          if (r.已填.撤销?.kind === "project_profile" && 退掉.has(`${r.已填.撤销.号}|${d.projectId}`)) return; // 回执还在路上，那条沟通已经撤了、画像也退了（T-1884）
          const 填 = { ...r.已填, followUpId: d.followUpId };
          set填们((cur) => [...cur.filter((x) => x.followUpId !== 填.followUpId), 填]);
          // 页面取新数；router.refresh 不清客户端状态，正在写的草稿还在
          路由.current.refresh();
        })
        .catch(() => {});
    };
    const 退掉 = new Set<string>();
    const 记退 = (e: Event) => { const x = (e as CustomEvent<画像退回事件>).detail; if (x.全退) 退掉.add(`${x.号}|${x.projectId}`); };
    window.addEventListener(画像退回事件名, 记退);
    window.addEventListener(事件名, 收);
    const 计时 = 计时们.current;
    return () => {
      控制.abort();
      window.removeEventListener(画像退回事件名, 记退);
      window.removeEventListener(事件名, 收);
      计时.forEach((t) => clearTimeout(t));
      计时.clear();
    };
  }, []);

  // 换页面：直接填的回执也不跟着走（渲染时比对上一页清掉）
  const 页键 = `${路径 ?? ""}|${当前项目 ?? ""}`;
  const [上页, set上页] = useState(页键);
  if (上页 !== 页键) {
    set上页(页键);
    set填们([]);
  }

  // 跳到别的页面：已经确认 / 忽略过的回执不跟着走（还在等你确认的卡留着）
  useEffect(() => {
    set卡们((cur) => {
      const 留 = cur.filter((c) => { const s = 况们.current.get(c.id); return s !== "done" && s !== "denied" && !恢复们.current.has(c.id); });
      for (const c of cur) if (!留.includes(c)) { clearTimeout(计时们.current.get(c.id)); 计时们.current.delete(c.id); 况们.current.delete(c.id); 恢复们.current.delete(c.id); }
      return 留.length === cur.length ? cur : 留;
    });
  }, [路径, 当前项目]);

  // 进项目页：把我在这个项目上确认写入（不限时间）、还没撤完的回执恢复回来（服务端只给本人的）
  useEffect(() => {
    const 项目 = 当前项目;
    if (!项目 || `${路径 ?? ""}|${项目}` !== 初始页.current) return;
    let 作废 = false;
    void import("@/actions/project-profile-actions")
      .then((m) => m.取恢复回执Action(项目))
      .then((们: 恢复回执[]) => {
        if (作废 || !Array.isArray(们) || !们.length) return;
        const 关了 = new Set(读关掉());
        const 新: 画像卡[] = [];
        for (const r of 们) {
          if (关了.has(r.审计号) || 关了.has(r.号) || 恢复们.current.has(r.卡.id)) continue;
          const 记号 = `restore:${r.审计号}`;
          const 时 = dayjs(r.at);
          const 回执 = { at: 时.isSame(dayjs(), "day") ? 时.format("HH:mm") : 时.format("MM-DD HH:mm"), 撤销: { kind: "project_profile", customerId: r.卡.customerId, projectId: 项目, 号: r.号 }, 画像项: r.画像项, 项态: r.项态, 项说明: r.项说明, ...(r.项目指引 ? { 项目指引: r.项目指引 } : {}), 项目 };
          记下回执(记号, 回执);
          记下建议结果(记号, "done");
          恢复们.current.set(r.卡.id, r.审计号);
          新.push(r.卡);
        }
        if (新.length) set恢复记号((cur) => ({ ...cur, ...Object.fromEntries(新.map((c) => [c.id, `restore:${恢复们.current.get(c.id)}`])) }));
        if (新.length) set卡们((cur) => [...cur.filter((c) => !新.some((n) => n.id === c.id)), ...新]);
      })
      .catch(() => {});
    return () => { 作废 = true; };
  }, [路径, 当前项目]);

  const 报 = useCallback((id: string, 况: 卡况) => {
    // 恢复回来的回执整卡撤完回到「等你确认」：没有可写的东西了，直接收掉（不当成 × 记）
    if (况.状态 === "idle" && 恢复们.current.has(id)) { 恢复们.current.delete(id); 收掉(id); return; }
    况们.current.set(id, 况.状态);
    set完们((cur) => { if (cur.has(id) === (况.状态 === "done")) return cur; const n = new Set(cur); if (况.状态 === "done") n.add(id); else n.delete(id); return n; });
    const 旧 = 计时们.current.get(id);
    if (旧) clearTimeout(旧);
    计时们.current.delete(id);
    // 确认后的回执（done，能撤 / 逐项退）不设计时，留到销售点「关闭」；忽略后的回执照旧自动收
    if (况.状态 === "denied" || (况.状态 === "done" && !况.能撤)) {
      计时们.current.set(id, setTimeout(() => 收掉(id), 回执停留毫秒));
    }
  }, [收掉]);

  const 有卡 = 卡们.length > 0 || 填们.length > 0;
  useEffect(() => {
    if (!要聚焦.current || !有卡) return;
    要聚焦.current = false;
    const 现焦 = document.activeElement;
    if (现焦 instanceof HTMLElement && 浮层.current?.contains(现焦)) return;
    // 焦点在输入框 / 弹窗里（或页面上有可见弹窗）时不抢：销售正在打字，卡弹出来不能把光标拽走
    if (有可见弹窗() || (现焦 instanceof HTMLElement && 焦点不能抢(现焦))) return;
    原焦点.current = 现焦 instanceof HTMLElement && 现焦 !== document.body ? 现焦 : null;
    浮层.current?.focus({ preventScroll: true });
  }, [卡们, 有卡]);
  // 卡收起（Esc / ×）时把焦点还给原来的元素；原元素已不在页面上就不还
  useEffect(() => {
    if (有卡) return;
    const 原 = 原焦点.current;
    原焦点.current = null;
    if (!原 || !原.isConnected) return;
    const 现焦 = document.activeElement;
    if (现焦 && 现焦 !== document.body) return;
    原.focus({ preventScroll: true });
  }, [有卡]);
  const 卡id们 = useRef<string[]>([]);
  useEffect(() => { 卡id们.current = 卡们.map((c) => c.id); }, [卡们]);
  // 卡开着时：焦点在卡外按 Esc 也收（有弹窗开着时让给弹窗）；开「记沟通」时（ent-profile-suggest-hide 事件）先收卡，不盖住弹窗和按钮
  useEffect(() => {
    if (!有卡) return;
    const 全收 = () => { 卡id们.current.slice().forEach((id) => 收掉(id, { 记: false })); set填们([]); };
    const 按键 = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (有可见弹窗()) return;
      全收();
    };
    document.addEventListener("keydown", 按键);
    window.addEventListener(画像建议收起事件名, 全收);
    return () => { document.removeEventListener("keydown", 按键); window.removeEventListener(画像建议收起事件名, 全收); };
  }, [有卡, 收掉]);

  if (!有卡) return null;
  return (
    <div ref={浮层} tabIndex={-1} className="profile-suggest-float" data-testid="profile-suggest-host">
      <div className="profile-suggest-head">
        <span>{卡们.length ? "AI 建议 · 补画像" : "AI · 补画像"}</span>
        {/* 有回执时每张回执自己带 ×，头部再摆一个就是两个重复的 ×：只在没有回执（全是等你确认的卡）时留头部这个 */}
        {完们.size === 0 && 填们.length === 0 && <button type="button" className="profile-suggest-close" aria-label="收起补画像建议" onClick={() => 卡们.forEach((c) => 收掉(c.id))}><CloseOutlined aria-hidden /></button>}
      </div>
      {填们.map((x) => (
        <ProfileFilledReceipt key={x.followUpId} 回执={x} 关={() => { if (x.号) 记关掉(x.号); set填们((cur) => cur.filter((y) => y.followUpId !== x.followUpId)); }} />
      ))}
      {卡们.map((c) => (
        <div key={c.id}>
          {完们.has(c.id) && (
            <div className="profile-suggest-one-bar">
              <button type="button" className="profile-suggest-one-close" aria-label="收起这条回执" onClick={() => 收掉(c.id)}><CloseOutlined aria-hidden /></button>
            </div>
          )}
          <ProposalCard
            proposal={c}
            {...(恢复记号[c.id] ? { 记号: 恢复记号[c.id] } : {})}
            报={报}
            忽略时={() => { void import("@/actions/project-profile-actions").then((m) => m.忽略画像建议Action(c.projectId ?? c.targetId, c.followUpId)); }}
          />
        </div>
      ))}
    </div>
  );
}
