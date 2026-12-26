"use client";

/**
 * 答完一轮就落库。
 *
 * 模块级，不挂在组件上：正在答的时候点「新对话」、切到别的对话、离开页面，那一轮从屏上没了、
 * 组件也可能卸载了，照样要答完、存进它原来的对话（lib/home-thread 的 归属 / 离屏）。
 * 只存答完的：停下和出错的不落。
 */
import { getJob, 订阅任务 } from "@/lib/ai-jobs";
import type { StreamJob } from "@/lib/ai-stream";
import { subscribe as 订阅屏, 待落轮次, 丢掉离屏, 认落, 认领对话, 当前归属 } from "@/lib/home-thread";
import type { AgentAnswer } from "@/lib/thread-history";
import { 落一轮 } from "./threads";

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
  }
  扫();
}

function 扫() {
  for (const { scope, turn: t, 归, 参, 在屏 } of 待落轮次()) {
    const job = getJob<StreamJob<AgentAnswer>>(`home:${t.id}`);
    // 离屏的：没开跑（没点确认的背调）、停下、出错的，丢掉
    if (!在屏 && (!job || job.status === "error")) 丢掉离屏(t.id);
    if (job?.status !== "done") continue;
    const 答 = (job.value?.answer?.text ?? job.value?.text ?? "").trim();
    // 先认领再发请求：任务表一变就会再扫，不占位的话同一轮会落两遍
    if (!在屏) 丢掉离屏(t.id);
    else if (!认落(scope, t.id)) continue;
    if (!答) continue;
    const 一轮 = {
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
        // 只记「带过卡」，不存卡：翻回来在下面写一行已失效（T-0774）
        ...(job.value?.answer?.proposals?.length ? { 带卡: true } : {}),
      },
      标题前缀: 参?.标题前缀,
      // 新建那条对话时记下「在哪一页问的」。标题前缀是给人看的，这个才是键
      scope,
    };
    归.链 = (归.链 ?? Promise.resolve())
      .then(async () => {
        if (归.删了) return;
        const r = await 落一轮({ conversationId: 归.id, ...一轮 });
        const 还开着 = 当前归属(scope) === 归;
        if (还开着) 认领对话(scope, r.conversationId);
        else 归.id = r.conversationId;
        for (const f of 听着) f({ scope, conversationId: r.conversationId, 在屏: 还开着 });
      })
      // 一轮没存上不拖住后面的
      .catch((e: unknown) => console.error("对话落库失败", e));
  }
}
