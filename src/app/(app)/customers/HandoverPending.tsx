"use client";

import { CheckOutlined, DownOutlined, UpOutlined, CloseOutlined } from "@/components/icons";
import { useViewAs } from "@/components/ViewAsContext";
import { useEffect, useRef, useState } from "react";
import { 滚到并闪 } from "@/lib/flash";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { 连着才刷新 } from "@/lib/refresh-online";
import dynamic from "next/dynamic";
import { Button, Modal, Select } from "antd";
import { 选过线不能换话 } from "@/lib/enterprise/handover-line-chosen";
import { SchemeAct, SchemeBar, SchemeChip, WhyOff, 说明脚 } from "@/components/SchemeC";
import { LinkPending } from "@/components/NavProgress";
import InlineConfirm from "@/components/InlineConfirm";
import { 一笔涉及客户数, 一笔项目数, 一起交的, 交接涉及客户总数, 交的, 列项目名, 审核行名单 } from "./handover-total";
import HandoverReviewRow from "./HandoverReviewRow";
import type { 审核行, 审核相关 } from "./handover-review-read";
import { 待交接说, type 待交接口径 } from "@/lib/enterprise/handover-count";
import ApproveNote from "@/components/ApproveNote";
import { 确认交接, 撤回交接, 拒收交接, 改接手人, type 交接行, type 接手名单 } from "@/actions/handover-actions";

const 线撤框 = dynamic(() => import("./HandoverLineWithdrawDialog"));
const 拒收框 = dynamic(() => import("./HandoverRejectDialog"));

/**
 * 企业版「交接中」（D10）：客户页顶上列出等我确认的交接、我发起还没被确认的。
 * 确认前这些客户还归原负责人，接手人的客户列表里没有；这里只给个数和前几位的名字，好决定接不接。
 * 离职交接（11-13 起「项目 → 离职交接」交的都要接手人确认）：交的可能是一位客户、一个项目或全部，标题按 离职说 写；
 * 发起人、总管理在「我发起的」里能撤回、改接手人。
 * 没有待确认的交接 = 什么都不显示（不是企业版的页面根本不放这个组件）
 */
export default function HandoverPending({ 等我确认, 我发起的, 候选 = [], 暂停话们, 我, 待交接概况, 取候选, 直达, 直达有, 审核 }: {
  /** 从「要我确认」的消息点进来（地址带 handover=1）：有等我确认的就展开、滚到眼前；用过就从地址里去掉 */
  直达?: boolean;
  /** 消息说的那一种（等我确认 / 等我审核）现在有没有；不给 = 只看等我确认 */
  直达有?: boolean;
  /** 和页头角标、离职交接页同一份口径（lib/enterprise/handover-count.ts）；没有待交接客户（接手人、普通销售）就不给，横幅照旧只写这几笔涉及几位 */
  待交接概况?: 待交接口径;
  等我确认: 交接行[]; 我发起的: 交接行[];
  /** 审核相关的三组读数（T-1752）：等我审核、我发起的审核中、我被驳回的 */
  审核?: Awaited<ReturnType<typeof 审核相关>>;
  /** 改接手人的下拉（X-46 ⑥）：同转让的负责人候选，服务端再挡一遍 */
  候选?: { id: string; name: string }[]; 我?: string;
  /** 被管理员暂停接收的人 → 原因：改接手人下拉里置灰写原因（服务端另拦，T-0384）；只含候选里有的 */
  暂停话们?: Record<string, string>;
  /** 改接手人下拉只列同一条业务线的人（T-0444）：点「改接手人」才调，服务端按这笔真会换人的客户 / 项目算好；不给 = 不筛（只在单测里） */
  取候选?: (id: string) => Promise<{ ok: true; 可选: string[] | null; 话: string | null } | { ok: false; error: string }>;
}) {
  const 视图中 = useViewAs();
  const router = useRouter();
  const [忙, set忙] = useState<string | null>(null);
  const [附言, set附言] = useState<Record<string, string>>({});
  /**
   * 接手成了的那几笔：按钮原地变「✓ 已接手」（原型 cu.handover）。服务端回了一句「说」（接了哪些、几位在交接期间被处理没转）的，
   * 刷新后这笔已不在「等我确认」里，横幅照样留着把这句写出来，点 ✕ 才收；没有「说」的跟着刷新自己收
   */
  const [接了, set接了] = useState<Map<string, { h: 交接行; 说?: string; 接手?: 接手名单 }>>(() => new Map());
  /** 没办成的原因：写在这一条横幅里，不弹顶部提示 */
  const [错, set错] = useState<Record<string, string>>({});
  const [改, set改] = useState<交接行 | null>(null);
  const [新, set新] = useState<string | undefined>();
  const [改错, set改错] = useState("");
  /** 改接手人下拉的同线名单：null = 不筛（还没取到 / 没给取法）；取失败按空名单处理（服务端写入也会拦，不放人进来） */
  const [同线, set同线] = useState<{ 可选: string[] | null; 话: string | null; 载入: boolean }>({ 可选: null, 话: null, 载入: false });
  const 第几次 = useRef(0); // 先点甲单、关掉又点乙单：甲单晚到的名单不盖乙单的
  const [面板开, set面板开] = useState(false);
  const [展开名单, set展开名单] = useState<Set<string>>(() => new Set());
  /** 条线总管理撤回本线同事发起的待生效交接：开框填理由（P-转-59），理由空时「撤回」灰 */
  const [线撤, set线撤] = useState<交接行 | null>(null);
  /** 接手人拒绝 / 拒收：开框写原因（T-1565），原因空时按钮灰 */
  const [拒, set拒] = useState<交接行 | null>(null);
  /** 这次在条上审掉的；通过且带「说」的另记一份，刷新后读数里没了也留着写出来，点 ✕ 才收 */
  const [审掉, set审掉] = useState<Map<string, "过" | "驳">>(() => new Map());
  const [审说, set审说] = useState<Map<string, { r: 审核行; 说: string }>>(() => new Map());
  const 条框 = useRef<HTMLDivElement>(null);
  const 有等我的 = 直达有 ?? 等我确认.length > 0;
  // 展开在渲染时改（不在 effect 里 setState）：每次「带着参数且有等我的」从无到有开一次，之后手动收起照旧
  const 要开 = !!直达 && 有等我的;
  const [开过, set开过] = useState(false);
  if (要开 !== 开过) {
    set开过(要开);
    if (要开) set面板开(true);
  }
  useEffect(() => {
    if (!直达) return;
    const u = new URL(window.location.href);
    u.searchParams.delete("handover");
    // 第一个参数传 null：Next 才同步路由，离开再回来不会又展开（同 link-focus 的 去记号）
    window.history.replaceState(null, "", u.pathname + u.search + u.hash);
    if (!有等我的) return;
    // 等面板画出来再滚
    window.requestAnimationFrame(() => 滚到并闪(条框.current, "start"));
  }, [直达, 有等我的]);
  const 留着的 = [...接了.values()].filter((x) => (x.说 || x.接手?.客户.length || x.接手?.项目?.length) && !等我确认.some((h) => h.id === x.h.id)).map((x) => x.h);
  const 待审 = (审核?.等我审核 ?? []).filter((r) => !审掉.has(r.id));
  // 已经列进「等你审核」的（含刚驳回、还没刷新回来的），别处不再列一遍
  const 审过的 = new Set([...(审核?.等我审核 ?? []).map((r) => r.id), ...[...审掉].filter(([, 做]) => 做 === "驳").map(([id]) => id)]);
  const 审中 = new Map((审核?.我发起的审核中 ?? []).map((r) => [r.id, r]));
  const 驳回的 = (审核?.我被驳回的 ?? []).filter((r) => !审过的.has(r.id));
  // 审核中但「我发起的」里没带到的，单列出来
  const 另审中 = [...审中.values()].filter((r) => !审过的.has(r.id) && !我发起的.some((h) => h.id === r.id));
  if (!等我确认.length && !我发起的.length && !留着的.length && !待审.length && !审说.size && !驳回的.length && !另审中.length) return null;

  /** 负责人本人转自己的 = 申请移交（X4）：说「接受 / 拒绝 / 撤回申请」 */
  const 是申请 = (h: 交接行) => h.kind === "转让" && h.自己的;
  /**
   * 确认接手：一步完成，不再弹确认（原型 cu.handover「不再确认」，接手是收下、不是丢掉）；
   * 撤回：原地确认（P-界面-40「撤回交接」= 原地确认），由 InlineConfirm 问过再进来；拒收：开框写了原因再进来。
   * 回 { ok:false } 给 InlineConfirm：问句留着可以再点
   */
  async function 办(h: 交接行, 做: "确认" | "拒收" | "撤回", 理由?: string) {
    set忙(h.id);
    set错((e) => ({ ...e, [h.id]: "" }));
    let 抛: unknown;
    try {
      const r = await (做 === "确认" ? 确认交接(h.id, 附言[h.id]) : 做 === "拒收" ? 拒收交接(h.id, 理由 ?? "") : 撤回交接(h.id, 理由));
      if (!r.ok) {
        set错((e) => ({ ...e, [h.id]: r.error }));
        return { ok: false, error: r.error };
      }
      if (做 === "确认") set接了((m) => new Map(m).set(h.id, { h: "现名单" in r && r.现名单 ? { ...h, 客户: r.现名单, 客户总数: r.客户 } : h, 说: "说" in r && r.说 ? r.说 : undefined, 接手: "接手" in r ? r.接手 : undefined }));
    } catch (x) {
      抛 = x;
      set错((e) => ({ ...e, [h.id]: "没办成，刷新再试" }));
      return { ok: false, error: "没办成，刷新再试" };
    } finally {
      set忙(null);
      连着才刷新(router, 抛);
    }
  }

  function 开改(h: 交接行) {
    set新(undefined);
    set改(h);
    set改错("");
    if (!取候选) return set同线({ 可选: null, 话: null, 载入: false });
    set同线({ 可选: [], 话: null, 载入: true });
    const 这次 = ++第几次.current;
    const 收 = (x: typeof 同线) => { if (这次 === 第几次.current) set同线(x); };
    取候选(h.id).then(
      (r) => 收(r.ok ? { 可选: r.可选, 话: r.话, 载入: false } : { 可选: [], 话: r.error, 载入: false }),
      () => 收({ 可选: [], 话: "没取到可选的人，刷新再试", 载入: false }),
    );
  }

  async function 改成() {
    if (!改 || !新) return;
    set忙(改.id);
    set改错("");
    let 抛: unknown;
    try {
      const r = await 改接手人(改.id, 新);
      if (!r.ok) set改错(r.error);
      else set改(null);
    } catch (x) {
      抛 = x;
      set改错("没办成，刷新再试");
    } finally {
      set忙(null);
      连着才刷新(router, 抛);
    }
  }

  // 发起人转的是自己名下的：写「自己名下」，不写两遍名字（11-03 C3-4，铃铛标题同样处理）
  const 范围 = (h: 交接行, 发起人说 = false) => {
    if (h.kind === "离职") return `离职成员「${h.从}」名下的 ${h.离职说}`;
    const 谁的 = 发起人说 && h.自己的 ? "自己名下" : `「${h.从}」名下`;
    return h.项目们 ? `${谁的}的 ${一笔项目数(h)} 个项目` : `${谁的}的 ${h.客户总数} 位客户`;
  };
  /** 「N 位客户」胶囊：转让可点开平铺名单（方案 C：顶部横幅不平铺名字）；离职交接只显示数（范围在说明里） */
  const 名单 = (h: 交接行) => {
    if (h.项目们) return null; // 项目单直接写出项目名，见 项目名单
    const 数 = 一笔涉及客户数(h);
    if (h.kind === "离职" || !h.客户.length) return 数 > 0 ? <span className="cu-ho-n" data-testid={`cu-ho-count-${h.id}`}>{数} 位客户</span> : null;
    const 开 = 展开名单.has(h.id);
    return (
      <SchemeAct 次 testid={`cu-ho-names-${h.id}`} onClick={() => set展开名单((m) => { const n = new Set(m); if (n.has(h.id)) n.delete(h.id); else n.add(h.id); return n; })}>{h.客户总数} 位客户 {开 ? <UpOutlined aria-hidden /> : <DownOutlined aria-hidden />}</SchemeAct>
    );
  };
  const 名单展开 = (h: 交接行) => h.kind !== "离职" && h.客户.length > 0 && 展开名单.has(h.id) && (
    <div className="sc-panel-names sc-panel-full" data-testid={`cu-ho-namelist-${h.id}`}>{h.客户.join("、")}{h.客户总数 > h.客户.length ? ` 等 ${h.客户总数} 位` : ""}</div>
  );
  const 项目名单 = (h: 交接行) => h.项目们 && <div className="sc-panel-names sc-panel-full" data-testid={`cu-ho-projects-${h.id}`}>{`项目：${列项目名(h.项目们, 一笔项目数(h))}`}</div>;
  // 过滤掉 0 位客户的空交接（离职交接不按客户数算；单独转项目的单没有客户，有项目就算）
  const 非空 = (h: 交接行) => h.kind === "离职" || h.客户总数 > 0 || 一笔项目数(h) > 0;
  const 待我 = 等我确认.filter(非空);
  const 待对方 = 我发起的.filter((h) => (h.状态 === "待确认" || h.状态 === "待审核") && 非空(h) && !审过的.has(h.id));
  const 作废 = 我发起的.filter((h) => h.状态 !== "待确认" && h.状态 !== "待审核");
  // 刚接下、留着给人看的不算待处理，点完当场就减，不等刷新回来（T-1547）
  const 还等我 = 待我.filter((h) => !接了.has(h.id));
  const 已接 = 待我.length - 还等我.length + 留着的.length;
  const 总笔 = 还等我.length + 待对方.length + 另审中.length;
  const 涉及 = 交接涉及客户总数([...还等我, ...待对方]);
  const 涉及项目 = [...还等我, ...待对方].reduce((n, h) => n + 一笔项目数(h), 0);
  const 涉及话 = [涉及 > 0 && `${涉及} 位客户`, 涉及项目 > 0 && `${涉及项目} 个项目`].filter(Boolean).join("、");
  const 离职笔 = [...还等我, ...待对方].filter((h) => h.kind === "离职").length;
  const 有离职 = 离职笔 > 0;
  if (!总笔 && !作废.length && !已接 && !待审.length && !审说.size && !驳回的.length) return null;
  const 条数 = 总笔 + 作废.length + 待审.length + 驳回的.length;
  const 全在审 = 待对方.every((h) => h.状态 === "待审核");
  const 原摘要 = 还等我.length
    ? `${还等我.length} 笔${一起交的(还等我)}交接等你确认${待对方.length ? `，${待对方.length} 笔${全在审 ? "等审核" : 待对方.some((h) => h.状态 === "待审核") ? "等审核或对方确认" : "等对方确认"}` : ""}`
    : 总笔 ? (全在审 ? `当前有 ${总笔} 笔移交申请等审核` : `当前有 ${总笔} 笔${一起交的([...待对方, ...另审中])}交接等待对方确认`)
    : 作废.length ? `有 ${作废.length} 笔移交没有转成，${一起交的(作废)}仍在你名下`
    : 驳回的.length ? `有 ${驳回的.length} 笔移交申请被驳回`
    : 已接 ? `已接下 ${已接} 笔${一起交的([...待我.filter((h) => 接了.has(h.id)), ...留着的])}交接` : "";
  const 摘要 = 待审.length ? `${待审.length} 笔移交等你审核${原摘要 ? `，${原摘要}` : ""}` : 原摘要 || "移交审核已通过";

  return (
    <div className="cu-ho-wrap" data-testid="cu-handover" ref={条框}>
      <SchemeBar kind={还等我.length || 待审.length ? "warn" : "info"} label="交接待确认" testid="cu-handover-bar"
        sub={有离职 && 待交接概况 && 待交接概况.客户数 > 0 ? 待交接说(待交接概况) : 涉及话 && !待审.length ? `共涉及 ${涉及话}${有离职 ? `（含离职交接 ${离职笔} 笔）` : ""}` : undefined}
        actions={<SchemeAct testid="cu-handover-toggle" onClick={() => set面板开((v) => !v)}>{条数 ? `查看并处理 (${条数})` : "查看"} {面板开 ? <UpOutlined aria-hidden /> : <DownOutlined aria-hidden />}</SchemeAct>}>
        {摘要}
      </SchemeBar>
      {面板开 && (
        <div className="sc-panel" data-testid="cu-handover-panel">
          {/* 逐笔统一紧凑单行（UI-1208e A1）：左「发起人 → 接手人」+「N 位客户」胶囊 + 状态说明，右侧操作靠右对齐（没有改接手人权限的行只有撤回，位置不变）；窄屏换行 */}
          {待审.filter((r) => !审说.has(r.id)).map((r) => (
            <HandoverReviewRow key={r.id} 行={r} 完={(做, 说) => { set审掉((m) => new Map(m).set(r.id, 做)); if (说) set审说((m) => new Map(m).set(r.id, { r, 说 })); }} />
          ))}
          {[...审说.values()].map(({ r, 说 }) => (
            <div key={r.id} className="sc-panel-row sc-panel-wrap cu-ho-row" data-testid={`cu-ho-row-${r.id}`}>
              <SchemeChip kind="ok">已通过</SchemeChip>
              <span className="cu-ho-who">{`「${r.从谁}」→「${r.给谁}」`}</span>
              <SchemeAct 次 ariaLabel="收起" onClick={() => set审说((m) => { const n = new Map(m); n.delete(r.id); return n; })}><CloseOutlined aria-hidden /></SchemeAct>
              <div className="cu-ho-said sc-panel-full" role="status">{说}</div>
            </div>
          ))}
          {[...待我, ...留着的].map((h) => (
            <div key={h.id} className="sc-panel-row sc-panel-wrap cu-ho-row" data-testid={`cu-ho-row-${h.id}`}>
              <SchemeChip kind={接了.has(h.id) ? "ok" : "warn"}>{接了.has(h.id) ? "已确认" : "等你确认"}</SchemeChip>
              <span className="cu-ho-who">{`「${h.发起人}」→ 你`}</span>
              {名单(h)}
              <span className="cu-ho-desc">
                {是申请(h) ? "申请移交，你接受后才生效" : h.kind === "离职" ? `${范围(h, true)}${h.reason ? `（${h.reason}）` : ""}` : ""}
              </span>
              {!接了.has(h.id) && !视图中 && <ApproveNote 值={附言[h.id] ?? ""} 改={(v) => set附言((m) => ({ ...m, [h.id]: v }))} 忙={忙 === h.id} />}
              {接了.has(h.id) ? <span className="cu-ho-done cu-ho-acts" role="status"><CheckOutlined aria-hidden /> {是申请(h) ? "已接受" : "已接手"}</span> : 视图中 ? null : <span className="sc-bar-act cu-ho-acts">
                <Button size="small" type="text" disabled={忙 === h.id} onClick={() => { set错((e) => ({ ...e, [h.id]: "" })); set拒(h); }}>{是申请(h) ? "拒绝" : "拒收"}</Button>
                <Button size="small" type="primary" loading={忙 === h.id} onClick={() => void 办(h, "确认")}>{是申请(h) ? "接受" : "确认接手"}</Button>
              </span>}
              {留着的.includes(h) && <SchemeAct 次 ariaLabel="收起" onClick={() => set接了((m) => { const n = new Map(m); n.delete(h.id); return n; })}><CloseOutlined aria-hidden /></SchemeAct>}
              {/* 转让的原因单独一行写全：接手人点接受前要看得到（一行省略会截掉） */}
              {h.kind === "转让" && h.reason && <div className="sc-panel-names sc-panel-full" data-testid={`cu-ho-why-${h.id}`}>{`转让原因：${h.reason}`}</div>}
              {名单展开(h)}
              {项目名单(h)}
              <div className="sc-panel-full">
                <span className="sc-bar-sub sc-bar-sub-flush">{是申请(h) ? `你接受后才转到你名下；不接受不生效，${交的(h)}还在原负责人名下。` : h.kind === "离职" ? `你确认后才转到你名下；${h.有会跳过 ? "标了「确认时会跳过」的这次不动，其余的" : ""}确认前还在离职成员名下，你的列表里看不到。` : h.项目们 ? "确认前这些项目还在原负责人名下。" : "确认前这些客户还在原负责人名下，你的客户列表里看不到。"}</span>
                {h.确认说明 && <div className="cu-ho-what">{h.确认说明}</div>}
                {错[h.id] && <div className="cu-ho-err" role="alert">{错[h.id]}</div>}
                {接了.get(h.id)?.说 && <div className="cu-ho-said" role="status">{接了.get(h.id)?.说}</div>}
                {/* F-078：接手后落点——已转到你名下的前几位（点名字去客户页），多了给去列表的入口；跟着 ✕ 收起 */}
                {接了.get(h.id)?.接手?.客户.length ? <div className="cu-ho-said" role="status" data-testid="ho-landing">
                  已转到你名下：{接了.get(h.id)!.接手!.客户.map((c, i) => <span key={c.id}>{i ? "、" : ""}<Link href={`/customers/${c.id}`}>{c.name}<LinkPending /></Link></span>)}
                  {接了.get(h.id)!.接手!.总数 > 接了.get(h.id)!.接手!.客户.length && <> 等 {接了.get(h.id)!.接手!.总数} 位，<Link href="/customers">去客户列表查看</Link></>}
                </div> : null}
                {/* 只交项目 / 全部交给带了项目：项目也给链接（点名字去项目页） */}
                {接了.get(h.id)?.接手?.项目?.length ? <div className="cu-ho-said" role="status" data-testid="ho-landing-projects">
                  已转到你名下的项目：{接了.get(h.id)!.接手!.项目!.map((p, i) => <span key={p.id}>{i ? "、" : ""}<Link href={`/projects/${p.id}`}>{p.name}<LinkPending /></Link></span>)}
                  {(接了.get(h.id)!.接手!.项目总数 ?? 0) > 接了.get(h.id)!.接手!.项目!.length && <> 等 {接了.get(h.id)!.接手!.项目总数} 个，<Link href="/projects">去项目看板查看</Link></>}
                </div> : null}
              </div>
            </div>
          ))}
          {待对方.map((h) => (
            <div key={h.id} className="sc-panel-row sc-panel-wrap cu-ho-row" data-testid={`cu-ho-row-${h.id}`}>
              <SchemeChip kind="info">{是申请(h) ? "移交申请中" : "交接中"}</SchemeChip>
              <span className="cu-ho-who">{`${h.发起人 === h.从 ? "我" : `「${h.发起人}」`} → 「${h.给}」`}</span>
              {名单(h)}
              <span className="cu-ho-desc">
                {h.kind === "离职" ? `${范围(h)}，` : ""}{h.状态 === "待审核" ? `等 ${审中.get(h.id)?.审核人名 ?? "审核人"} 审核` : `待「${h.给}」确认`}{是申请(h) ? (h.状态 === "待审核" ? "，通过并确认前仍在原负责人名下" : "，确认前仍在原负责人名下") : ""}
              </span>
              {!视图中 && <span className="sc-bar-act cu-ho-acts">
                {h.我能改接手人 ? <WhyOff why={h.选过线 && 选过线不能换话}><SchemeAct disabled={忙 === h.id || h.选过线} onClick={() => 开改(h)}>改接手人</SchemeAct></WhyOff> : null}
                {h.我能撤回 && h.要理由 ? (
                  <SchemeAct 次 disabled={忙 === h.id} onClick={() => { set线撤(h); }}>撤回</SchemeAct>
                ) : h.我能撤回 ? (
                  <InlineConfirm 问="撤回后不转" 是={是申请(h) ? "撤回申请" : "撤回"} 中性 做={() => 办(h, "撤回")}>
                    <SchemeAct 次 disabled={忙 === h.id}>{是申请(h) ? "撤回申请" : "撤回"}</SchemeAct>
                  </InlineConfirm>
                ) : null}
              </span>}
              {名单展开(h)}
              {项目名单(h)}
              {/* 原因只写这一处（展开的名单里不再带一遍）：单转项目常显，客户的单展开名单时看得到 */}
              {h.kind === "转让" && h.reason && (h.项目们 || 展开名单.has(h.id) || !h.客户.length) && <div className="sc-panel-names sc-panel-full" data-testid={`cu-ho-why-${h.id}`}>{`转让原因：${h.reason}`}</div>}
              {错[h.id] && <div className="cu-ho-err sc-panel-full" role="alert">{错[h.id]}</div>}
            </div>
          ))}
          {另审中.map((r) => (
            <div key={r.id} className="sc-panel-row sc-panel-wrap" data-testid={`cu-ho-row-${r.id}`}>
              <SchemeChip kind="info">移交申请中</SchemeChip>
              <span className="sc-panel-main sc-panel-wrapmain">{`「${r.从谁}」→「${r.给谁}」，等 ${r.审核人名 ?? "审核人"} 审核`}<span className="sc-bar-sub">{审核行名单(r)}</span></span>
            </div>
          ))}
          {驳回的.map((r) => (
            <div key={r.id} className="sc-panel-row sc-panel-wrap" data-testid={`cu-ho-row-${r.id}`}>
              <SchemeChip kind="idle">申请已驳回</SchemeChip>
              <span className="sc-panel-main sc-panel-wrapmain">{`「${r.从谁}」→「${r.给谁}」，${r.审核人名 ? `「${r.审核人名}」驳回` : "已驳回"}`}<span className="sc-bar-sub">{`${审核行名单(r) && `${审核行名单(r)}。`}${r.驳回理由 ? `驳回理由：${r.驳回理由}` : ""}`}</span><span className="sc-bar-sub">{`归属没有变，${交的(r)}仍在原负责人名下。`}</span></span>
            </div>
          ))}
          {作废.map((h) => (
            // 系统作废的申请移交（挂满 7 天没人处理，11-10）：只说明，没有可点的
            <div key={h.id} className="sc-panel-row" data-testid={`cu-ho-row-${h.id}`}>
              <SchemeChip kind="idle">{`申请${h.状态}`}</SchemeChip>
              <span className="sc-panel-main sc-panel-wrapmain">{`${范围(h, true)}，原接手人「${h.给}」`}<span className="sc-bar-sub">{`${交的(h)}仍在你名下，归属没有变；需要的话可以重新申请移交。`}</span></span>
            </div>
          ))}
        </div>
      )}
      {/* 条线总管理撤回理由框：点了「撤回」才取这块（速度闸门，客户列表首屏不带） */}
      {线撤 ? <线撤框 行={线撤} 忙={忙 === 线撤.id} 错={错[线撤.id]} 办={(理由) => 办(线撤, "撤回", 理由)} 关={() => set线撤(null)} /> : null}
      {拒 ? <拒收框 行={拒} 叫={是申请(拒) ? "拒绝" : "拒收"} 忙={忙 === 拒.id} 错={错[拒.id]} 办={(原因) => 办(拒, "拒收", 原因)} 关={() => set拒(null)} /> : null}
      <Modal open={!!改} title="改接手人" okText="改" cancelText="取消" onCancel={() => { set改(null); set改错(""); }} onOk={改成}
        footer={说明脚(!新 && "先选新接手人")} okButtonProps={{ disabled: !新, loading: !!改 && 忙 === 改.id }} destroyOnHidden>
        <p>{改?.kind === "离职" ? "这笔离职交接改给另一位，等新接手人确认" : "移交申请改给另一位，要重新审核，通过后等新接手人确认"}；原接手人「{改?.给}」不用再确认。</p>
        <Select showSearch optionFilterProp="label" style={{ width: "100%" }} placeholder="选新接手人" value={新} onChange={set新} loading={同线.载入}
          options={候选.filter((u) => u.id !== 改?.接手人id && (改?.kind === "离职" || u.id !== 我) && (!同线.可选 || 同线.可选.includes(u.id))).map((u) => (暂停话们?.[u.id] ? { value: u.id, label: `${u.name}（${暂停话们[u.id]}）`, disabled: true } : { value: u.id, label: u.name }))} />
        {同线.话 && !同线.载入 && 同线.可选?.length === 0 && <div className="csq-err" role="alert" data-testid="cu-ho-pick-none">{同线.话}</div>}
        {改错 && <div className="csq-err" role="alert">{改错}</div>}
      </Modal>
    </div>
  );
}
