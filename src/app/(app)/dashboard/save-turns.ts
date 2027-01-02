"use client";

/**
 * 答完一轮就落库。
 *
 * 模块级，不挂在组件上：正在答的时候点「新对话」、切到别的对话、离开页面，那一轮从屏上没了、
 * 组件也可能卸载了，照样要答完、存进它原来的对话（lib/home-thread 的 归属 / 离屏）。
 * 存答完的，和中途停下的（T-1219：点停止、断网、关页面；refs.停了）；别的出错不落。
 */
import { getJob, 订阅任务 } from "@/lib/ai-jobs";
import { cancelStream, type StreamJob } from "@/lib/agent/ai-stream";
import { subscribe as 订阅屏, 待落轮次, 丢掉离屏, 认落, 认领对话, 当前归属, 撤认, type Turn, type 归属, type 落库参数 } from "@/lib/agent/home-thread";
import type { AgentAnswer } from "@/lib/agent/thread-history";
import { 落一轮 } from "@/actions/chat-threads";
import { 记带卡 } from "@/lib/ai-card-refs";

type 落完 = { scope: string; conversationId: string; /** 那条对话现在还开在这一屏上 */ 在屏: boolean };
const 听着 = new Set<(x: 落完) => void>();
let 盯上了 = false;

export function 订阅落库(f: (x: 落完) => void) {
  听着.add(f);
  return () => void 听着.delete(f);
}

/** 扫一遍有没有答完还没存的。第一次调起就一直盯着任务表和各屏 */
export function 落盘() {
  if (!盯上了) {
    盯上了 = true;
    订阅任务(扫);
    订阅屏(扫);
    window.addEventListener("online", () => 欠账.forEach((_, 归) => 冲(归)));
    window.addEventListener("pagehide", 关页面);
  }
  扫();
}

type 一轮参 = Parameters<typeof 落一轮>[0];
/** 停下那一轮没存上的（多半是断网）：按对话排着，连上网或这条对话再存东西时按顺序补 */
const 欠账 = new Map<归属, { 做: () => Promise<void>; 补: boolean }[]>();

function 冲(归: 归属) {
  归.链 = (归.链 ?? Promise.resolve()).then(async () => {
    const 队 = 欠账.get(归) ?? [];
    while (队.length) {
      try {
        await 队[0].做();
      } catch (e) {
        console.error("对话落库失败", e);
        if (队[0].补) return; // 留着，后面的也不越过它
      }
      队.shift();
    }
    欠账.delete(归);
  });
}

/** 停下的轮次：跑过的步骤照存，没跑完的那一步记成被打断 */
const 打断步 = (job: StreamJob<AgentAnswer> | undefined) =>
  job?.steps?.filter((s) => s.id !== "answer").map((s) => (s.status === "running" ? { ...s, status: "done" as const, detail: "被打断" } : s));

function 停下的一轮(scope: string, t: Turn, job: StreamJob<AgentAnswer> | undefined, 参: 落库参数 | undefined): 一轮参 {
  return { question: t.question, answer: (job?.text ?? "").trim(), model: 参?.model ?? "", steps: 打断步(job), refs: { 停了: true }, 标题前缀: 参?.标题前缀, scope };
}

/** 关页面 / 刷新时还在答的：服务端动作会跟着页面一起被掐掉，改用 keepalive 交给 /api/ai/stream 存 */
function 关页面() {
  for (const { scope, turn: t, 归, 参, 在屏 } of 待落轮次()) {
    const key = `home:${t.id}`;
    const job = getJob<StreamJob<AgentAnswer>>(key);
    if (job?.status !== "loading" || t.kind === "research") continue;
    if (!在屏) 丢掉离屏(t.id);
    else if (!认落(scope, t.id)) continue;
    const 停存 = (t.停存 ??= {});
    const 一轮 = { ...停下的一轮(scope, t, job.value, 参), conversationId: 归.id, 换掉: 停存.行 };
    cancelStream(key);
    let body = JSON.stringify({ mode: "stopped", turn: 一轮 });
    // keepalive 的请求体上限 64KB：超了先丢步骤
    if (new Blob([body]).size > 60_000) body = JSON.stringify({ mode: "stopped", turn: { ...一轮, steps: undefined } });
    // 页面从后退缓存回来时，这一屏接得上
    void fetch("/api/ai/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true })
      .then((r) => r.json())
      .then((r: { conversationId?: string; messageId?: string }) => {
        停存.行 = r.messageId;
        if (r.conversationId && 当前归属(scope) === 归) 认领对话(scope, r.conversationId);
      })
      .catch(() => {});
  }
}

function 扫() {
  for (const { scope, turn: t, 归, 参, 在屏 } of 待落轮次()) {
    const job = getJob<StreamJob<AgentAnswer>>(`home:${t.id}`);
    // 停下的那一轮点了重新回答：放开认领，新答案顶掉库里那半截
    if (job?.status === "loading" && 在屏 && t.停存 && !t.停存.完) 撤认(scope, t.id);
    const 停了 = job?.status === "error" && job.value?.停了 === true && t.kind !== "research";
    // 离屏的：没开跑（没点确认的背调）、出错的，丢掉
    if (!在屏 && (!job || (job.status === "error" && !停了))) 丢掉离屏(t.id);
    if (job?.status !== "done" && !停了) continue;
    const 答 = (job?.value?.answer?.text ?? job?.value?.text ?? "").trim();
    // 先认领再发请求：任务表一变就会再扫，不占位的话同一轮会落两遍
    if (!在屏) 丢掉离屏(t.id);
    else if (!认落(scope, t.id)) continue;
    if (!停了 && !答) continue;
    const 停存 = 停了 ? (t.停存 ??= {}) : t.停存;
    if (停存 && !停了) 停存.完 = true;
    const 一轮: 一轮参 = 停了 ? 停下的一轮(scope, t, job?.value, 参) : {
      question: t.question,
      answer: 答,
      model: 参?.model ?? "",
      ms: job.value?.ms ?? null,
      steps: job.value?.steps,
      // 建议卡不存：它是一件当时就处理完的事，翻历史不该再摆回来。背调的整份报告存着：翻历史还是那张卡
      refs: {
        records: job.value?.answer?.records ?? [],
        customers: job.value?.answer?.customers ?? [],
        ...(job.value?.answer?.research ? { research: job.value.answer.research } : {}),
        ...(job.value?.answer?.同名 ? { 同名: job.value.answer.同名 } : {}),
        // 只读标记（HC-2b）也存下：翻回这段对话，带锁那行和「不给写的追问」照旧
        ...(job.value?.answer?.写不了 ? { 写不了: job.value.answer.写不了 } : {}),
        ...(job.value?.answer?.拒了写 ? { 拒了写: true } : {}),
        // 只记「带过卡」，不存卡：翻回来在下面写一行已失效（T-0774）；另记各张卡号，写成了的照实说（T-1449、T-1559）
        ...记带卡(job.value?.answer?.proposals),
      },
      标题前缀: 参?.标题前缀,
      // 新建那条对话时记下「在哪一页问的」。标题前缀是给人看的，这个才是键
      scope,
    };
    const 做 = async () => {
      if (归.删了) return;
      const r = await 落一轮({ ...一轮, conversationId: 归.id, ...(停存?.行 ? { 换掉: 停存.行 } : {}) });
      if (停存) 停存.行 = r.messageId;
      const 还开着 = 当前归属(scope) === 归;
      if (还开着) 认领对话(scope, r.conversationId);
      else 归.id = r.conversationId;
      for (const f of 听着) f({ scope, conversationId: r.conversationId, 在屏: 还开着 });
    };
    // 一轮没存上不拖住后面的；只有停下的那一轮留着补
    // 往原数组里接：上一轮还在存时，正在跑的 冲 拿着的就是这一个，换新数组这一轮会跟着整条被删掉
    const 队 = 欠账.get(归) ?? [];
    队.push({ 做, 补: 停了 });
    欠账.set(归, 队);
    冲(归);
  }
}
