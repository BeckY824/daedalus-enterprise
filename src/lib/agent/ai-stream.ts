"use client";

/**
 * 浏览器这一侧消费 /api/ai/stream：把 SSE 事件逐条写进 ai-jobs 的任务里。
 * 组件只订阅任务，不碰网络；切页不会中断读取，因为读取跑在模块级的 runJob 里。
 */
import { runJob, patchJob, type 任务标签 } from "@/lib/ai-jobs";
import { mergeSteps, type StepEvent } from "@/lib/ai-steps";
import { 初始状态, 归约, type 背调状态 } from "@/lib/research/state";
import type { 研究事件 } from "@/lib/research/types";

export type StreamBody =
  | {
      mode: "agent";
      question: string;
      /** 这一问的发出时刻：粘贴的聊天没写日期时按它换算「下周三」 */
      发出于?: number;
      model?: string;
      /** 之前几轮的问答，让模型接得住指代 */
      history?: { q: string; a: string }[];
      /** 这段对话的同名客户序号表（上一答带回来的 answer.同名），原样带上 */
      同名?: [string, string[]][];
      /**
       * 当前页是什么（lib/enterprise/ai-context-page.ts 生成）。
       * **不拼进 question**：意图直连的正则跑在 question 上，拼进去会误命中，
       * 而且存进对话历史的问题会变成一坨。所以走单独的字段，服务端单独喂给模型。
       */
      pageContext?: string;
      /** 同一份上下文的结构化那半（这一页哪张表、列着谁），服务端意图直连用。见 lib/enterprise/ai-context-page.ts 的 页面范围 */
      pageScope?: { 表: string; 工具: string; 参数: string; 名字: string[] };
      /**
       * 这一问带的文件：浏览器里读成的文本，只随这一问发一次，服务端不落库。
       * 见 components/AskFiles.tsx 和 api/ai/stream 里的收法。
       */
      files?: { name: string; text: string }[];
      /** 企业版认名片：认出来的那张新线索卡，服务端重收一遍、换成固定提示词（lib/card-scan/agent-prompt.ts） */
      card?: unknown;
      /** 2026-11-01 起一次可发多张（一人一张），带上发图时打的那句话 words */
      cards?: unknown;
      words?: string;
      /** 从哪个入口问的：只有首页那一屏带「首页AI框」，服务端据此才判粘贴直写（缺省 = 不直写；只能收窄） */
      入口?: "首页AI框";
    }
  | { mode: "brief"; customerId: string; question?: string }
  /** 找卡点（T-1151，customers/[id]/stuck-ai.ts）：回 answer.stuck */
  | { mode: "stuck"; customerId: string }
  /** 背调（lib/research）：公司名必填；从客户详情页发起的带客户 id */
  | { mode: "research"; company: string; customerId?: string; /** 背调模式里那句原话，带给模型（让它知道人关心什么） */ need?: string; mail?: unknown; /** 找公司后接着背调：找公司那一次的编号和点选的那家（lib/research/stream.ts 收接着） */ runId?: string; pick?: unknown }
  /** 只有人名 + 电话、没有公司：先找公司（lib/research/person.ts） */
  | { mode: "research"; person: { name?: string; phone: string }; need?: string };

export type StreamJob<T> = {
  steps: StepEvent[];
  answer?: T;
  ms?: number;
  /** 流式回答的已到达文本 */
  text?: string;
  /** 背调：事件一条条叠成的状态（lib/research/state.ts）。只有 mode=research 才有 */
  research?: 背调状态;
  /** 这一问没答完就断了（人点停、断网）：照样落库、写「已停止」（T-1219）。服务端回的出错不算 */
  停了?: true;
};

/** randomUUID 只在安全上下文（https / localhost）才有；客户服务器若走 http 内网地址就没有，退回 getRandomValues */
function 新问题号(): string {
  const c = globalThis.crypto;
  if (typeof c.randomUUID === "function") return c.randomUUID();
  return Array.from(c.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}

const controllers = new Map<string, AbortController>();

/**
 * 问题号（服务端计量防重复用，route.ts 校验 8-64 位字母数字下划线横杠；只有 agent 问答带）。
 * 每次真正发出一问生成一个新号；同一个 key 的这一问**还在进行中**又被触发时复用原号（服务端认出是同一问、不重复冻结）。
 * 这一问结束（有结果、报错、网络断了都算）就清掉：之后点重试一律是新问题、新号——
 * 服务端对已收口的号会回「请求号已收口」，复用只会直接报错。
 */
const 在途号 = new Map<string, string>();

/** 回答中途连接断了：写出过正文的说一句「保留」（只有问答把正文摆在屏上，简报、背调不说） */
const 断网话 = (mode: StreamBody["mode"], text: string) => (mode === "agent" && text ? "网络断了，已写出的保留，可以重试" : "网络断了，可以重试");

/** 用户按 Esc：中断请求，任务标成出错并保留已走的步骤 */
export function cancelStream(key: string) {
  controllers.get(key)?.abort();
}

export function runStream<T>(key: string, body: StreamBody, meta?: string, 标签?: 任务标签): void {
  runJob<StreamJob<T>>(
    key,
    async () => {
      try {
        return await (async () => {
      const t0 = Date.now();
      let steps: StepEvent[] = [];
      let text = "";
      let research: 背调状态 | undefined =
        body.mode !== "research" ? undefined : "person" in body ? 初始状态({ name: body.person.name || body.person.phone }) : 初始状态({ name: body.company, customerId: body.customerId });
      patchJob<StreamJob<T>>(key, { steps });
      const ac = new AbortController();
      controllers.set(key, ac);
      let res: Response;
      const 问题号 = body.mode === "agent" ? 在途号.get(key) ?? 新问题号() : undefined;
      if (问题号) 在途号.set(key, 问题号);
      try {
        res = await fetch("/api/ai/stream", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(问题号 ? { ...body, questionId: 问题号 } : body), signal: ac.signal });
      } catch (e) {
        controllers.delete(key);
        return { ok: false, error: e instanceof Error && e.name === "AbortError" ? "已取消" : "网络错误，请稍后重试", value: { steps, 停了: true } };
      }
      if (!res.ok || !res.body) {
        // 切换视图期间 proxy 把提问挡成 403、带一句 { error }（视图里不能调 AI）：照写，不写「请求失败（403）」（T-0821）
        const 话 = res.status === 403 ? await res.json().then((j: { error?: unknown } | null) => j?.error, () => null) : null;
        return { ok: false, error: typeof 话 === "string" && 话 ? 话 : `请求失败（${res.status}）` };
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let final: { ok: true; value: StreamJob<T> } | { ok: false; error: string; code?: string; value?: StreamJob<T> } | null = null;
      let finished = false;
      while (!finished) {
        let chunkRead: ReadableStreamReadResult<Uint8Array>;
        try {
          chunkRead = await reader.read();
        } catch {
          controllers.delete(key);
          // 读流抛错不都是人停的：只有 cancelStream 掐过才算「已取消」（界面写「已停下」），别的是连接断了（T-0923）。结果先到了的算答完
          if (final) return final;
          if (ac.signal.aborted) return { ok: false, error: "已取消", value: { steps, text, research, 停了: true } };
          return { ok: false, error: 断网话(body.mode, text), value: { steps, text, research, 停了: true } };
        }
        const { value, done } = chunkRead;
        if (done) {
          // 最后一个事件后面可能没有空行，补一个把它冲出来
          buf += decoder.decode() + "\n\n";
          finished = true;
        } else {
          buf += decoder.decode(value, { stream: true });
        }
        let idx: number;
        while ((idx = buf.indexOf("\n\n")) !== -1) {
          const chunk = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          const line = chunk.split("\n").find((l) => l.startsWith("data:"));
          if (!line) continue;
          let ev: unknown;
          try {
            ev = JSON.parse(line.slice(5).trim());
          } catch {
            continue;
          }
          const e = ev as { type: string } & Record<string, unknown>;
          if (e.type === "research" && research && e.e && typeof e.e === "object") {
            // 背调的过程事件：叠进状态，界面订阅的是这份状态（一条条展开就靠它）
            research = 归约(research, e.e as 研究事件);
            patchJob<StreamJob<T>>(key, { steps, text, research });
          } else if (e.type === "step") {
            steps = mergeSteps(steps, e as unknown as StepEvent);
            patchJob<StreamJob<T>>(key, { steps, text, research });
          } else if (e.type === "token" && typeof e.text === "string") {
            text += e.text;
            patchJob<StreamJob<T>>(key, { steps, text });
          } else if (e.type === "reset") {
            /*
              **把已经推出去的正文抹掉，重新开始。**

              服务端发现刚才那一段根本不是答案（工具调用的协议标记、光秃秃一个工具名、
              只承诺不执行——三种都是 bakeoff 真跑出来的）时会发它，紧接着重答一遍。

              没有它的话，重答只能靠「先攒完再验再推」，那等于所有回答都不流式了。
              有了它，常见的好情况照样逐字蹦，坏情况一闪而过再被替换掉。
              客户端和本地服务是同一个包发的，不存在只认 token 不认 reset 的旧客户端。
            */
            text = "";
            patchJob<StreamJob<T>>(key, { steps, text });
          } else if (e.type === "result") {
            const r = e as unknown as { ok: boolean; answer?: T; error?: string; code?: unknown };
            // 出错也把走过的步骤留着：人能看到卡在哪一步。code 是服务端的固定错误码（lib/ai-stream-codes.ts），界面按它认超时
            final = r.ok
              ? { ok: true, value: { steps, answer: r.answer, text, ms: Date.now() - t0, research } }
              : { ok: false, error: r.error ?? "生成失败", ...(typeof r.code === "string" ? { code: r.code } : {}), value: { steps, text, ms: Date.now() - t0, research } };
          }
        }
      }
      controllers.delete(key);
      return final ?? { ok: false, error: 断网话(body.mode, text), value: { steps, text, research, 停了: true } };
        })();
      } finally {
        在途号.delete(key); // 这一问结束（结果 / 报错 / 断网都算）：号作废，之后重试是新问题
      }
    },
    meta,
    标签,
  );
}
