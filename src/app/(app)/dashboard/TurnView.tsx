"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Tooltip } from "antd";
import { useCopy } from "@/lib/clipboard";
import { CopyOutlined, ReloadOutlined, LockOutlined, CheckCircleOutlined, ExclamationCircleOutlined, LoadingOutlined } from "@/components/icons";
import type { 卡况 } from "@/components/ProposalCard";
import { ProposalCard, ProposalBatch, 预热确认卡, useFollowCard } from "./ProposalLazy";
import { 对话截图 } from "@/lib/card-scan/originals";
import AiStatus, { type AiStatus态 } from "@/components/AiStatus";
import { AI流错误码 } from "@/lib/ai-stream-codes";
import dynamic from "next/dynamic";
import StreamMarkdown from "@/components/StreamMarkdown";
import { 实体链Context } from "@/components/Markdown";
import RecordPeek from "@/components/RecordPeek";
import { useNarrow } from "@/lib/roster";
import { 找实体, 复制文, type 链段 } from "@/lib/ai-entity-link";
import type { BriefRecord } from "@/lib/ai-draft";
import { useBusiness } from "@/lib/business-client";
import { statusLabel } from "@/lib/business-config";
import { clearJob, useJob } from "@/lib/ai-jobs";
import type { StreamJob } from "@/lib/agent/ai-stream";
import type { Turn } from "@/lib/agent/home-thread";
import type { AgentAnswer } from "@/lib/agent/thread-history";
import type { 提到的客户 } from "@/lib/agent/run";
import { 认死胡同 } from "@/lib/ask-dead-end";
import type { StepEvent } from "@/lib/ai-steps";
import { dayjs, fmtMonthDayTime } from "@/lib/utils";
import { 起草, 草稿键, useCopyDraft } from "@/components/draft-jobs";
import UserAvatar from "@/components/UserAvatar";
import AiCost, { useAiOutOfCredits } from "@/components/AiCost";
import { ResearchRun, ResearchPick, ResearchPerson } from "./ResearchLazy";
import TurnMenu, { 有表格 } from "./TurnMenu"; import { WhyOff } from "@/components/SchemeC"; import { LinkPending } from "@/components/NavProgress"; import { AI用完话 } from "@/lib/disabled-why";

// 后发照片那张「存到刚建的客户名下」卡（11-01 速度闸门）：AI 面板每一页都在，用到时才去拿
const PhotoSaveCard = dynamic(() => import("@/components/PhotoSaveCard"), { ssr: false });

/** 对话里的一轮：问题、过程条、回答、建议卡、提到的客户。首页和右侧 AI 面板共用 */

/** 回答还没带引用时给同一个空数组：每次给个新的 []，StreamMarkdown 里所有块都会当成变了重渲 */
const 没有引用: BriefRecord[] = [];

function whenLabel(at: number): string {
  const d = dayjs(at);
  const m = dayjs().diff(d, "minute");
  if (m < 1) return "刚刚";
  if (m < 60) return `${m} 分钟前`;
  return d.isSame(dayjs(), "day") ? d.format("HH:mm") : fmtMonthDayTime(at);
}

/**
 * 自动滚动的两条规矩。
 *
 * 之前的写法是 turn.scrollIntoView({ block: "end" })，把轮次底边对齐到**视口**底边。
 * 但输入框是 position:sticky bottom:0、实测 104px 高，正好盖住视口最底下那一条——
 * 于是每次发送，刚发出的问题（top 404）就落在输入框（top 396）后面，
 * 正在生成的回答也永远差最后一百多像素露不出来。页面还会停在离真正底部 130px 的地方。
 *
 * 所以：
 *   1. 所有滚动目标都留出输入框的高度（--cli-composer-h，由 ResizeObserver 实时量）
 *   2. 只在用户已经贴着底部时才跟随。答案还在流的时候人往上翻是常事，
 *      不判断就会把他一次次拽回来
 */
function composerH(): number {
  const v = getComputedStyle(document.documentElement).getPropertyValue("--cli-composer-h");
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : 104;
}

/**
 * 这一屏在**哪个容器里**滚。
 *
 * 宽模式（首页）：聊天就是整页，容器是文档，返回 null。
 * 窄模式（右侧面板）：容器是 `.dock-body`——**必须认出它来**，否则
 * `scrollIntoView` 会把祖先链上每一个滚动容器都滚一遍，文档也在那条链上，
 * 于是在功能页问一句，左边那一整栏跟着往下跑了 588px
 * （2026-09-19 实测：发送前 scrollTop=0，发送后 588.5）。
 * 对话是对话，正文不该动。
 */
export function 滚动容器(el: HTMLElement | null): HTMLElement | null {
  const 面板 = el?.closest<HTMLElement>(".dock-body");
  if (面板) return 面板;
  /*
    首页对话框（设计语言 HC-1，只驾驶舱问过之后）：对话在 .cli-log 里滚，整页不滚。
    别的时候 .cli-log 不滚、还是整页滚，所以要看它真在不在滚，不能光认类名
  */
  const log = el?.closest<HTMLElement>(".cli-log");
  if (log && /(auto|scroll)/.test(getComputedStyle(log).overflowY)) return log;
  return null;
}

/** 首页对话框在框里滚（HC-1）：发出去的那一问顶到框顶、回答往下长，不跟着答案往下拽（用户 11-22 选 C12-A）。全局浮窗照旧跟随 */
function 首页框里(容器: HTMLElement | null): boolean {
  return !!容器?.classList.contains("cli-log");
}

/**
 * 还在不在「跟着答案往下看」的状态。
 *
 * **不能靠位置推断。** 原来的判据是「离底部够近就跟」，在整页滚动下成立
 * （页面一路跟着答案走，自然一直贴着底）。但在面板那个容器里不成立：
 * 只要有一次没跟上，容器就永远显得「离底部很远」，从此再也不跟——
 * 答案在看不见的地方一路生成完（2026-09-19 改容器滚动时当场踩到）。
 *
 * 所以改成显式的：**开始一轮就跟，人自己滚一下就停。**
 * 人往上翻是想看前面的东西，那时再把他拽回来才是真的烦。
 */
function 贴着底部(容器: HTMLElement | null): boolean {
  const 余量 = composerH() + 90;
  if (容器) return 容器.scrollHeight - 容器.scrollTop - 容器.clientHeight < 余量;
  return document.documentElement.scrollHeight - window.scrollY - window.innerHeight < 余量;
}

/** 把这一轮滚到容器顶部 / 底部。容器为 null 时才退回 scrollIntoView（那时滚的就是文档） */
function 滚到(el: HTMLElement | null, 位置: "start" | "end") {
  if (!el) return;
  const 容器 = 滚动容器(el);
  if (!容器) {
    el.scrollIntoView({ behavior: "smooth", block: 位置 });
    return;
  }
  if (位置 === "end") {
    容器.scrollTo({ top: 容器.scrollHeight, behavior: "smooth" });
    return;
  }
  const 相对 = el.getBoundingClientRect().top - 容器.getBoundingClientRect().top + 容器.scrollTop;
  容器.scrollTo({ top: Math.max(0, Math.round(相对)), behavior: "smooth" });
}

export default function TurnView({
  turn,
  onRetry,
  onRemove,
  onAsk,
  on选定,
  on改,
  scrollOnMount,
  userName,
}: {
  turn: Turn;
  onRetry: () => void;
  onRemove: () => void;
  onAsk: (q: string) => void;
  /** 背调模式里认不准是哪家、人点选了以后（lib/research/target.ts） */
  on选定?: (公司: string) => void;
  /** 只有人名 + 电话那一轮：点选了候选公司（接着背调）/「其实是公司名」 */
  on改?: (patch: Partial<Turn>) => void;
  scrollOnMount: boolean;
  /** 当前账号名：「你的话」旁边的头像和左栏账号行同一个组件（UserAvatar） */
  userName?: string;
}) {
  const b = useBusiness();
  const 复制 = useCopy();
  const AI已用完 = useAiOutOfCredits();
  /* 设计语言 HC-2a（C8-A）：操作行的 × 收进 ⋯（复制为表格 / 引用到新问题 / 移除这一轮）；状态条不写「Esc 打断」 */
  const job = useJob<StreamJob<AgentAnswer>>(`home:${turn.id}`);
  const ref = useRef<HTMLDivElement>(null);
  const done = job?.status === "done" || job?.status === "error";
  const 在答 = Boolean(job) && !done; useEffect(() => { if (在答) 预热确认卡(); }, [在答]);
  /** 已读小勾（飞书式）：服务端收到这一问、开始回话（有过程步、有字、背调有状态）= 已读；还没动静 = 发送中；没收到就出错 = 失败 */
  const 送达: 送达态 = job?.status === "done" || job?.error === "已取消" || (job?.value && ((job.value.steps?.length ?? 0) > 0 || Boolean(job.value.text) || Boolean(job.value.research)))
    ? "已读"
    : job?.status === "error" ? "失败" : "发送中";
  /** 这一轮每张建议卡现在什么状态（卡片自己报上来）：还有没处理的，状态条就是「等你确认」 */
  const [卡况们, set卡况们] = useState<Record<string, 卡况>>({});
  const 报卡 = useCallback((id: string, 况: 卡况) => set卡况们((m) => (m[id]?.状态 === 况.状态 ? m : { ...m, [id]: 况 })), []);
  /**
   * 「移除这一轮」先不真移（审查 M16）：原地收成一行「已移除 · 撤销」，5 秒后才真的去掉。
   * × 紧挨着 ↻，一点就连同还没确认的建议卡一起没了，原来也不能反悔。
   * 这 5 秒里离开这一页（组件卸掉）就当默认了，照样移除。
   */
  const [移走中, set移走中] = useState(false);
  const 移走 = useRef(onRemove);
  useEffect(() => {
    移走.current = onRemove;
  });
  useEffect(() => {
    if (!移走中) return;
    const t = setTimeout(() => 移走.current(), 5000);
    return () => {
      clearTimeout(t);
    };
  }, [移走中]);
  const 移走中Ref = useRef(false);
  useEffect(() => {
    移走中Ref.current = 移走中;
  }, [移走中]);
  useEffect(() => () => {
    if (移走中Ref.current) 移走.current();
  }, []);
  /*
    重新回答 / 重试 / 再问一次：和刚发一问一样（HC-1 3703 实操补点：老对话最后一轮点「重新回答」，问句停在框底附近、
    回答全在视线下面）。onRetry 那头把这一轮记成「刚发的」（TurnLog），这里再记一次数——
    同一轮连着重答两次时「刚发的」没变，靠这个数让下面那个效果再顶一次
  */
  const [重答次, set重答次] = useState(0);
  const 重答 = () => {
    onRetry();
    set重答次((n) => n + 1);
  };
  // 刚发出的这一问（或刚点了重答的这一轮）：把问题滚到视口顶部，答案往下面的空白里生成。
  // 不能用 block:"end"——那会把它顶到输入框后面，人看不见自己刚发的话。
  // 只在「变成刚发的」那一刻（挂上时、或重答时、或排队的那一轮露出来时）顶一次；翻历史不乱跳
  // 设计语言 HC-3：排队的那一轮先不画（挪到输入框上方的小签），轮到它开跑时才露出来——那时再滚
  const 排队藏着 = !!turn.queued;
  useEffect(() => {
    if (!scrollOnMount || 排队藏着) return;
    滚到(ref.current, "start");
  }, [scrollOnMount, 重答次, 排队藏着]);

  /*
    流式跟随。整页滚动（首页）时沿用老判据「离底部够近就跟」；
    面板那个容器里改用显式开关——见 贴着底部 上面那段：
    位置推断在容器里会一次失手就永久失效。
  */
  const 跟随中 = useRef(true);
  useEffect(() => {
    const 容器 = 滚动容器(ref.current);
    if (!容器) return;
    // 人自己滚一下就停下跟随；滚回底部再继续
    const on = () => {
      跟随中.current = 容器.scrollHeight - 容器.scrollTop - 容器.clientHeight < composerH() + 90;
    };
    容器.addEventListener("wheel", on, { passive: true });
    容器.addEventListener("touchmove", on, { passive: true });
    return () => {
      容器.removeEventListener("wheel", on);
      容器.removeEventListener("touchmove", on);
    };
    // 排队藏着的那一轮还没画（ref 是空的）：露出来时再认一次滚动容器
  }, [排队藏着]);
  const 跟一下 = useCallback(() => {
    const 容器 = 滚动容器(ref.current);
    if (首页框里(容器)) return;
    if (容器 ? !跟随中.current : !贴着底部(null)) return;
    滚到(ref.current, "end");
  }, []);
  /*
    步骤也算「长了东西」（3704 实操 #410）：还在查数据、正文一个字没出时，浮窗里步骤条一步步变高（换步、多一行），
    原来只认正文字数，答案前那段不跟，离底部最远差 74px。首页框里本来就不跟（首页框里），这里只影响浮窗 / 整页
  */
  const 步况 = (job?.value?.steps ?? []).map((s) => `${s.id}:${s.status}`).join("|");
  useEffect(跟一下, [跟一下, job?.value?.text?.length, done, 步况]); useFollowCard(ref, 跟一下, done, Object.keys(卡况们).length);

  const interrupted = job?.status === "error" && job.error === "已取消";
  const 停了 = Boolean(job?.value?.停了 || job?.value?.answer?.停了); // 停下的（当场和翻历史一个样）：末尾小字「已停止」（T-1219）
  /*
    问题还在、回答的任务没了。0.39.0 上这是**点一下侧栏「AI 任务」**的后果
    （那时点的是 clearJob，把任务连答案一起删了），屏上就剩一个光秃秃的问题气泡，
    没有任何解释、也没有出路。0.39.1 起那条路没了（收起任务只摘标签），
    其余每一处 clearJob 都紧跟着把这一轮也去掉或重跑，所以这个状态不该再出现。
    留这一行是兜底：万一哪天又漏出来，人看见的是一句话和一个「再问一次」，
    而不是一个死胡同。排队中的那一轮不算——它本来就还没开跑。
  */
  const 答案没了 = !job && !turn.queued;
  const steps: StepEvent[] = (job?.value?.steps ?? [])
    .filter((s) => s.id !== "answer")
    .map((s) => (job?.status === "error" && s.status === "running" ? { ...s, status: interrupted ? ("done" as const) : ("error" as const), detail: interrupted ? "被打断" : s.detail } : s));
  const text = job?.value?.text ?? job?.value?.answer?.text ?? "";
  const 查过几次工具 = (job?.value?.steps ?? []).filter((x) => x.id !== "answer" && x.status === "done").length; // 0 = 一条数据都没查就答了
  const 死胡同 = 停了 ? null : 认死胡同(text, turn.question, 查过几次工具);
  const answer = job?.status === "done" ? job.value?.answer : undefined;
  const writing = job?.value?.steps?.some((s) => s.id === "answer" && s.status === "running");
  const ms = job?.value?.ms;
  /*
    还有几张等人确认。停用的卡（老存档里的商机卡，点不了确认）不算——算进去状态条就永远停在「等你确认」。
    刷新后翻出来的历史轮次本来就不还原建议卡（lib/agent/thread-history.ts 的 proposals: []），自然是 0
  */
  const 待确认 = (answer?.proposals ?? []).filter((p) => {
    if (p.kind === "add_opportunity") return false;
    const st = 卡况们[p.id]?.状态 ?? "idle";
    return st === "idle" || st === "saving";
  }).length;
  const 态: AiStatus态 = !done ? "running" : interrupted ? "interrupted" : job?.status === "error" ? "error" : 待确认 > 0 ? "wait" : "done";
  /* 答完了、一个工具都没调、也没卡要确认：状态条只会写一句「没查数据」，不摆（和原来没步骤就不出摘要一样） */
  const 摆状态条 = Boolean(job) && (!done || steps.length > 0 || 态 === "error" || 态 === "wait");
  /**
   * 这一轮答完之后能接着问什么。最多三条，全部由这次回答提到的人生成。
   * 只读账号（服务端标的 写不了，HC-2b / P-全局-04）不给「排一次跟进」这种写的——点了也写不了
   */
  const 看得到的客户 = answer ? answer.customers.filter((c) => !c.无权限) : []; // 翻历史时现在看不到的（threads.ts 读对话 标 无权限，T-0730）：不链、不生成追问，「涉及」那行写「已无权限查看」
  const 追问 = [
    ...看得到的客户.slice(0, 2).map((c) => `${c.name}这边下一步该做什么`),
    ...(看得到的客户.length > 0 && answer?.proposals.length === 0 && !answer?.写不了 ? [`帮我给${看得到的客户[0].name}排一次跟进`] : []),
  ].slice(0, 3);
  /*
    只读被拒（HC-2b，C11-A）：服务端的固定标记（answer.拒了写），流着的时候看步骤里有没有 say_read_only 那一步——
    答案一出来那行就在，不等答完才跳出来。说法统一一句，不靠模型自己那段话
  */
  const 只读被拒 = Boolean(answer?.拒了写) || (job?.value?.steps ?? []).some((s) => s.label.startsWith("say_read_only"));
  // 回答里的客户名变链接（HC-2b，C6-A）：答完以后，只认这一轮 answer.customers 里带 id 的名字（lib/ai-entity-link.ts）。
  // 还在流的时候不链（名单要等结果事件才到），答完一次性链上
  const 链客户 = answer ? 看得到的客户 : null;
  // 偏移按屏上画的那份字算（StreamMarkdown 画的是 text，去掉 \r），不按 answer.text：两者偶尔不一样（服务端最后换过一句）
  const 答文 = answer ? text : undefined;
  const 实体链 = useMemo(() => {
    if (!链客户?.length || !答文) return null;
    const 段们 = 找实体(答文.replace(/\r/g, ""), 链客户);
    if (!段们.length) return null;
    const 按id = new Map(链客户.map((c) => [c.id, c]));
    return {
      段们,
      画: (段: 链段, 字: React.ReactNode) => {
        const c = 按id.get(段.id)!;
        return (
          <RecordPeek 客户={c} 状态={c.followStatus ? statusLabel(b, c.followStatus) : undefined} 客户叫={b.customer} 回答时={turn.历史}>
            {字}
          </RecordPeek>
        );
      },
    };
  }, [链客户, 答文, b, turn.历史]);

  if (排队藏着) return null;

  if (移走中) {
    return (
      <div ref={ref} className="cli-turn cli-turn-gone" role="status">
        <span className="cli-turn-gone-t">已移除「{turn.question.length > 24 ? turn.question.slice(0, 24) + "…" : turn.question}」</span>
        <button type="button" className="cli-link" onClick={() => set移走中(false)}>
          撤销
        </button>
      </div>
    );
  }

  /*
    背调那一轮：回答不是一段字，是一张背调卡（components/research）。确认、流式展开、存进客户都在卡里；
    这里只留问题气泡和底下那一排（重新背调 / 移除 / 时间）
  */
  if (turn.kind === "research" && (turn.公司 || turn.待选 || turn.人)) {
    return (
      <div ref={ref} className={`cli-turn${scrollOnMount ? " cli-turn-new" : ""}`}>
        <UserMsg question={turn.question} userName={userName} 送达={送达} />
        <AiMsg>
        {turn.公司 ? (
          <ResearchRun
            jobKey={`home:${turn.id}`}
            company={turn.公司}
            直接开跑={turn.直接}
            需求={turn.需求}
            邮件={turn.邮件}
            接着={turn.接着}
            onCancel={() => set移走中(true)}
            任务去={`/dashboard#turn-${turn.id}`}
          />
        ) : turn.人 ? (
          <ResearchPerson
            jobKey={`home:${turn.id}:person`}
            名={turn.人.名}
            电话={turn.人.电话}
            需求={turn.需求}
            onPick={(c, runId, 证据, 出现) => on改?.({ 公司: c.公司, 接着: { runId, 人: turn.人!, 候选: c, 出现, 证据 } })}
            onAsCompany={(公司) => on改?.({ 公司, 人: undefined })}
            onCancel={() => set移走中(true)}
            任务去={`/dashboard#turn-${turn.id}`}
          />
        ) : (
          turn.待选 && <ResearchPick 待选={turn.待选} onPick={(c) => on选定?.(c)} onCancel={() => set移走中(true)} />
        )}
        {done && (
          <div className="cli-bar">
            <Tooltip title="重新背调（会再扣一次）">
              <button type="button" className="cli-ic" aria-label="重新背调" onClick={重答}>
                <ReloadOutlined />
              </button>
            </Tooltip>
            <TurnMenu 根={ref} 问句={turn.question} 表格={false} on移除={() => set移走中(true)} />
            <span className="cli-bar-t">{whenLabel(turn.at)}</span>
          </div>
        )}
        </AiMsg>
      </div>
    );
  }

  return (
    <div ref={ref} className={`cli-turn${scrollOnMount ? " cli-turn-new" : ""}`}>
      <UserMsg question={turn.question} userName={userName} 送达={送达} />
      <AiMsg>

      {turn.queued && (
        <div className="cli-step">
          <span className="cli-dot cli-dot-idle" />
          <span className="cli-step-l">排队中，等上一问答完</span>
          <button type="button" className="cli-link" onClick={onRemove}>
            取消
          </button>
        </div>
      )}

      {/* 一条回答一个状态条：跑着写在做什么，做完收成一行，出错写停在第几步（components/AiStatus.tsx） */}
      {摆状态条 && job && (
        <AiStatus
          steps={steps}
          态={态}
          起={job.startedAt}
          ms={ms ?? (job.status === "error" && job.endedAt ? job.endedAt - job.startedAt : undefined)}
          客户={b.customer}
          原因={job.status === "error" ? job.error : undefined}
          超时={job.status === "error" && job.code === AI流错误码.超时}
          写着={writing}
          等确认={待确认}
          onRetry={重答}
        />
      )}

      {只读被拒 && (
        <div className="cli-ro" role="note">
          <LockOutlined />
          只读账号能问，不能让 AI 记录或修改
        </div>
      )}

      {text && (
        <div className="cli-a">
          <实体链Context.Provider value={实体链}>
            <StreamMarkdown text={text} records={answer?.records ?? job?.value?.answer?.records ?? 没有引用} 流着={!done} 出字了={跟一下} />
          </实体链Context.Provider>
          {!done && <span className="cli-caret" />}
        </div>
      )}{done && 停了 && <div className="cli-stopped">已停止</div>}

      {/*
        **答不上来的时候别留死胡同。** 一天只有 3 次免费提问，一句「没查到，
        你给个更完整的姓名」当场吃掉三分之一，而人只剩「再问一次、再烧一次」这一条路。
        这里给一条**不走模型、一次额度都不花**的：直接去列表页搜那个词。
        摘不出词就不出现——把人送到一个搜「的」的列表页比不给这条路更糟。
      */}
      {done && 死胡同 && (
        <div className="cli-deadend">
          <span>没查到？</span>
          <Link className="cli-link" href={`/customers?keyword=${encodeURIComponent(死胡同.词)}`}>
            去库里搜「{死胡同.词}」
          </Link>
          <span className="cli-deadend-n">不算一次提问</span>
        </div>
      )}

      {答案没了 && (
        <div className="cli-stopped">
          <span className="cli-stop-mark" />
          这一条的回答不在了
          <button type="button" className="cli-link" onClick={重答}>
            再问一次
          </button>
        </div>
      )}

      {answer && turn.存照片 && (
        <div className="prop-list">
          <PhotoSaveCard 存照片={turn.存照片} />
        </div>
      )}

      {answer && answer.proposals?.length > 0 && (
        <div className="prop-list">
          {/* 同一轮 ≥2 张卡并成一张「待确认 N 项」清单；只有 1 张照旧 */}
          {answer.proposals.length >= 2 ? (
            <ProposalBatch proposals={answer.proposals} 记号前缀={`home:${turn.id}`} 自动确认卡id={answer.直写} 报={报卡} 对话截图={对话截图(turn.id)} />
          ) : (
            answer.proposals.map((p) => <ProposalCard key={p.id} proposal={p} 记号={`home:${turn.id}:${p.id}`} 自动确认={answer.直写 === p.id} 报={报卡} 对话截图={对话截图(turn.id)} />)
          )}
        </div>
      )}

      {answer?.已写入?.map((x, i) => <div key={i} className="cli-card-gone" role="note">{x.话 ?? "新客户已写入"}{x.href && <>{" "}<Link className="cli-link" href={x.href}>查看<LinkPending /></Link></>}</div>)}{answer?.卡已失效 && <div className="cli-card-gone" role="note">这张确认卡已失效；没确认或已撤销的，要记请再说一遍</div>}{/* 旧回答当时带过确认卡，卡不还原（T-0774） */}
      {/* 涉及 N 位客户（HC-2b，页首第 4 件默认「留，缩成一行」）：一行名字，名字是链接、悬停小卡里能起草 */}
      {answer && answer.customers.length > 0 && <InvolvedLine customers={answer.customers.slice(0, 5)} 总数={answer.customers.length} 回答时={turn.历史} />}

      {/*
        回答后面跟着下一步（照 eigent 那条：结果 → 简报 → 建议的后续）。
        追问只从**这次回答真的提到的人**里长出来，不凭空造两个问题挂在那儿——
        一个点不出东西的追问比没有追问更糟。
      */}
      {done && 追问.length > 0 && (
        <div className="cli-next">
          {追问.map((q) => (
            <button key={q} type="button" className="cli-q" onClick={() => onAsk(q)}>
              {q}
            </button>
          ))}
        </div>
      )}

      {done && (
        <div className="cli-bar">
          {answer?.text && (
            <Tooltip title="复制回答">
              <button
                type="button"
                className="cli-ic"
                aria-label="复制回答"
                onClick={() => void 复制(复制文(answer.text), "已复制")}
              >
                <CopyOutlined />
              </button>
            </Tooltip>
          )}
          <WhyOff why={AI已用完 && AI用完话}><Tooltip title="重新回答">
            <button type="button" className="cli-ic" aria-label="重新回答" disabled={AI已用完} onClick={重答}>
              <ReloadOutlined />
              <AiCost />
            </button>
          </Tooltip></WhyOff>
          <TurnMenu 根={ref} 问句={turn.question} 表格={有表格(answer?.text ?? text)} on移除={() => set移走中(true)} />
          <span className="cli-bar-t">{whenLabel(turn.at)}</span>
        </div>
      )}
      </AiMsg>
    </div>
  );
}

type 送达态 = "发送中" | "已读" | "失败";

/**
 * 你的话：右侧浅蓝气泡 + 右边你的头像（和左栏账号行同一个 UserAvatar）；气泡左边是已读小勾（飞书式）。
 * 发送中 = 空心圈转着，已读 = 圆圈勾，失败 = 红色叹号圈（出错样式照旧在回答区里写原因）
 */
function UserMsg({ question, userName, 送达 }: { question: string; userName?: string; 送达: 送达态 }) {
  return (
    <div className="cli-user">
      <span className={`cli-read cli-read-${送达 === "已读" ? "ok" : 送达 === "失败" ? "fail" : "wait"}`} role="img" aria-label={送达 === "已读" ? "已读" : 送达 === "失败" ? "没发出去" : "发送中"}>
        {送达 === "已读" ? <CheckCircleOutlined /> : 送达 === "失败" ? <ExclamationCircleOutlined /> : <LoadingOutlined />}
      </span>
      <div className="cli-bubble">{question}</div>
      {userName ? <UserAvatar name={userName} size={36} fontSize={14} /> : null}
    </div>
  );
}

/** 助手的话：左边「X³」头像（纯前端生成），右边灰气泡，里面是过程、回答、卡片、底栏 */
function AiMsg({ children }: { children: React.ReactNode }) {
  return (
    <div className="cli-ai">
      <span className="cli-ai-av" aria-hidden>X³</span>
      <div className="cli-ai-bub">{children}</div>
    </div>
  );
}

/**
 * 「涉及 N 位客户：A · B · C」一行（HC-2b）。名字是链接、悬停出小卡（负责人、状态、上次跟进），
 * 小卡底下「起草跟进话术」；起草好的话术照旧在这一行下面就地展开（和原来卡片里一样，复制 / 收起）
 */
function InvolvedLine({ customers, 总数, 回答时 }: { customers: 提到的客户[]; 总数: number; 回答时?: boolean }) {
  const b = useBusiness();
  const AI已用完 = useAiOutOfCredits();
  /* 触屏没有悬停、小卡出不来：每个名字后面直接摆一颗「起草」（点击区 44），起草入口不丢（11-22 定） */
  const 触屏 = useNarrow("(hover: none)");
  return (
    <div className="cli-inv-w">
      <div className="cli-inv">
        <span className="cli-inv-h">
          涉及 {总数} 位{b.customer}：
        </span>
        {customers.map((c, i) => (
          <span key={c.id} className="cli-inv-i">
            {c.无权限 ? <span className="cli-inv-gone">已无权限查看</span> : (
            <RecordPeek
              客户={c}
              状态={c.followStatus ? statusLabel(b, c.followStatus) : undefined}
              客户叫={b.customer}
              回答时={回答时}
              动作={<DraftButton id={c.id} disabled={AI已用完} />}
            >
              {c.name}
            </RecordPeek>
            )}
            {触屏 && !c.无权限 && <DraftButton id={c.id} disabled={AI已用完} 短名={c.name} />}
            {/* 间隔点挂在前一个名字后面：折行时下一行从名字起头，不从一个点起头 */}
            {i < customers.length - 1 && <span className="cli-inv-sep" aria-hidden="true">·</span>}
          </span>
        ))}
      </div>
      {customers.filter((c) => !c.无权限).map((c) => (
        <Drafts key={c.id} id={c.id} />
      ))}
    </div>
  );
}

/** 起草跟进话术。给了 短名 = 触屏那一行名字后面的小钮：只写「起草」、点击区 44，读屏念全称 */
function DraftButton({ id, disabled, 短名 }: { id: string; disabled: boolean; 短名?: string }) {
  const job = useJob<string>(草稿键("wakeup", id));
  const 在起 = job?.status === "loading";
  return (
    <WhyOff why={!在起 && disabled && AI用完话}><button
      type="button"
      className={短名 ? "cli-link cli-inv-draft" : "cli-link"}
      aria-label={短名 ? `起草跟进话术：${短名}` : undefined}
      onClick={() => 起草("wakeup", id, "从首页发起")}
      disabled={在起 || disabled}
    >
      {在起 ? "起草中…" : 短名 ? "起草" : "起草跟进话术"}
      {!在起 && <AiCost />}
    </button></WhyOff>
  );
}

/** 起草好的话术（或出错那句）：和卡片里那一份同一个样子 */
function Drafts({ id }: { id: string }) {
  const 复制 = useCopyDraft();
  const job = useJob<string>(草稿键("wakeup", id));
  if (job?.status === "done" && job.value)
    return (
      <div className="cli-draft">
        <div>{job.value}</div>
        <div>
          <button type="button" className="cli-link" onClick={() => 复制(job.value!)}>
            复制
          </button>
          <button type="button" className="cli-link" onClick={() => clearJob(草稿键("wakeup", id))}>
            收起
          </button>
        </div>
      </div>
    );
  if (job?.status === "error") return <div className="cli-err">{job.error}</div>;
  return null;
}
