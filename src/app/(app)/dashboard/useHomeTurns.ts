"use client";
import { useEffect, useEffectEvent } from "react";
import { useRouter } from "next/navigation";
import type { 页面范围 } from "@/lib/enterprise/ai-context-page";
import { getJob, useRunningKey, 建议结果 } from "@/lib/ai-jobs";
import { 卡片记号 } from "@/lib/agent/card-state-note";
import { runStream, cancelStream, type StreamJob } from "@/lib/agent/ai-stream";
import { dequeueTurn, 首页屏, useThread, 设落库参数, type Turn } from "@/lib/agent/home-thread";
import { 载入历史, 末个同名, type AgentAnswer, type 历史消息 } from "@/lib/agent/thread-history";
import { useAiOutOfCredits } from "@/components/AiCost";
import { Esc归别人 } from "@/lib/esc";
import { 停下话 } from "@/lib/agent/answer-cap";
import { 挑带上文 } from "@/lib/agent/carry-turns";
import { 落盘, 订阅落库 } from "./save-turns";

/**
 * 这一屏的对话本身：哪几轮、谁在跑、谁在排队、答完落库、Esc 打断。
 *
 * 从 HomeChat 里拆出来（2026-10-24）：原来这些和输入框的状态挤在同一个组件里，
 * 打一个字整屏的对话记录都跟着重渲。现在输入框的状态归 Composer，
 * 这里只在「换了一轮 / 有一轮开跑或停了」时才变。
 */
export function useHomeTurns({ 会话, scope, model, 模式, 上下文提示, 上下文范围, 标题前缀, on出队 }: {
  会话: { id: string; title: string; messages: 历史消息[] } | null;
  scope: string;
  model: string;
  模式: "宽" | "窄";
  上下文提示?: string;
  上下文范围?: 页面范围;
  标题前缀?: string;
  /** 排队的那一问出队开跑了：HomeChat 这时才把它记成「刚发的」（#441 审查 1，排队时不记） */
  on出队?: (id: string) => void;
}) {
  const AI已用完 = useAiOutOfCredits();
  const router = useRouter();
  const turns = useThread(scope);
  const runningKey = useRunningKey(turns.map((t) => `home:${t.id}`));

  /**
   * 库 → 这一屏。
   *
   * 只在「换了一条对话」时真的换内容（见 home-thread 的 载入对话）：
   * 从客户页切回首页也会跑这个 effect，那时候不能把正在流的那一轮冲掉。
   * 地址上没有 ?c= 时什么都不做——新建对话走的是中栏那颗键，不是靠地址栏。
   */
  useEffect(() => {
    if (!会话) return;
    载入历史(scope, 会话);
  }, [会话, scope]);

  /**
   * 答完一轮就落库。落库本身在 save-turns（模块级）：屏换走、组件卸载了也照样存。
   * 这里只交两样：这一屏落库用的参数；落完以后地址和列表跟上。
   */
  useEffect(() => {
    设落库参数(scope, { model, 标题前缀 });
    落盘();
  }, [turns, runningKey, model, scope, 标题前缀]);
  useEffect(
    () =>
      订阅落库((x) => {
        /*
          地址对上那条对话（replace：翻历史时后退键不该退回「同一屏但没有 ?c=」）。
          **只在首页做**：窄模式下人在客户页顺手问一句，把地址改成 /dashboard 就是把他跳走了。
          这一屏已经换走了的不改地址：不抢当前选中。
        */
        if (模式 === "宽" && x.scope === scope && x.在屏) router.replace(`/dashboard?c=${x.conversationId}`, { scroll: false });
        // 中栏那条列表要跟着出现 / 换顺序
        router.refresh();
      }),
    [router, 模式, scope],
  );
  const running = runningKey ? turns.find((t) => `home:${t.id}` === runningKey) : undefined;
  const queued = turns.find((t) => t.queued);

  /**
   * 把这一问之前已经答完的几轮带上去，模型才接得住「他」「那个」「再约一下」。
   *
   * 还在流的不带：文本是半截的，喂回去只会让它照着半截往下编。停下的带上，开头写明是停掉的半截（T-1219）。
   * 条数和长度这里先收一道（lib/agent/carry-turns.ts），服务端还会再收一道——上下文是要按 token 付钱的，
   * 而且它会原样进 prompt，两边都不能只信对方。
   */
  function 收集上下文(到: string, 问: string): { q: string; a: string }[] {
    const out: { q: string; a: string }[] = [];
    for (const t of turns) {
      if (t.id === 到) break;
      const job = getJob<StreamJob<AgentAnswer>>(`home:${t.id}`);
      const 停了 = job?.value?.停了 || job?.value?.answer?.停了;
      if (job?.status !== "done" && !停了) continue;
      const 字 = (job?.value?.answer?.text ?? job?.value?.text ?? "").trim();
      // 记号放开头：服务端只留开头
      const 卡 = 卡片记号((job?.value?.answer?.proposals ?? []).map((p) => 建议结果(`home:${t.id}:${p.id}`)));
      const a = !停了 ? 卡 + 字 : 字 ? `${停下话}${卡}${字}` : `（这一问还没回答就被停掉了）${卡}`;
      if (a) out.push({ q: t.question, a });
    }
    return 挑带上文(out, 问); // 最近几轮照原样、更早的只留要紧的（T-1829）；接着写时最早那句要求、断掉的那一答不被挤掉（T-0927）
  }

  function start(turn: Turn) {
    // 背调那一轮不在这里开跑：先出确认卡（扣几次、还剩几次），人点「开始」才跑，见 components/research/ResearchRun
    if (AI已用完 || turn.kind === "research") return;
    runStream<AgentAnswer>(
      `home:${turn.id}`,
      { mode: "agent", question: turn.question, 发出于: turn.at, model, history: 收集上下文(turn.id, turn.question), 同名: 末个同名(turns.map((t) => getJob<StreamJob<AgentAnswer>>(`home:${t.id}`)?.value?.answer)), files: turn.files, pageContext: 上下文提示, pageScope: 上下文范围, card: turn.名片, cards: turn.名片们, words: turn.话, ...(scope === 首页屏 && 模式 === "宽" ? { 入口: "首页AI框" as const } : {}) },
      undefined,
      // 带上标签，这一问就会出现在侧栏的「AI 任务」里：切去别的页面也看得见它跑完没有，
      // 点一下回到这一条。问题本身当名字，截短到一行
      // 窄模式下人在别的页面问的，点任务不该把他拽去首页——留在原地，面板里那一条就是
      { 名: turn.question.slice(0, 18), 去: 模式 === "宽" ? `/dashboard#turn-${turn.id}` : undefined },
    );
  }

  /*
    排队的下一问：前一问一停（答完 / 出错 / 被打断）就自动发出去。
    只该在「谁在跑、谁在排队、还有没有次数」变了的时候判断一次；发的时候用的是这一刻的 scope、模型、上下文——
    start 每次渲染都是新函数，放进依赖会让它每次渲染都跑，所以包成 effect event
  */
  const 发排队的 = useEffectEvent((t: Turn) => {
    dequeueTurn(scope, t.id);
    on出队?.(t.id);
    start(t);
  });
  useEffect(() => {
    if (running || !queued || AI已用完) return;
    发排队的(queued);
  }, [running, queued, AI已用完]);

  /*
    Esc：打断正在跑的那一问（页面任何地方按都行）。⌘K 聚焦在 AskBox 里，两页共用一份。
    **只接没人要的那一下**（审查 M7）：关斜杠菜单、关跳转单、关日期选择、取消输入法拼音时，
    Esc 是给最上面那一层的，不该顺手把底下已经花了次数的回答打断。判断在 lib/esc.ts
  */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!running || Esc归别人(e)) return;
      cancelStream(`home:${running.id}`);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running]);

  return { turns, runningKey, running, start, AI已用完 };
}

export type 这一屏 = ReturnType<typeof useHomeTurns>;
