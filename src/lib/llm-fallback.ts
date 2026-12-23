/**
 * 备用模型（T-0705）：主模型这一次「上游出问题」时，换环境变量 LLM_FALLBACK_MODEL 指的模型再发一次。
 * 不设这个变量 = 行为完全不变。判断只看错误的类型，不看也不记任何内容。
 *
 * 会换：请求超时（llm.ts 自己的重发用完后仍超时）、5xx（502/503/504 重发一次后仍失败，其余 5xx 同算）、429。
 * 不换：4xx 参数错（400/401/402/404/422…，换模型也是同一份参数）、模型回了坏 JSON（走原来的修复重试）、
 *       人点了停（AbortError，或调用方传进来的 signal 已中止）。
 * 思考能力表（不认 thinking、思考预算）本来就按「接口地址 + 模型名」分别记（llm.ts 上游键），备用模型自己试探，不沿用主模型的结论。
 */
export type 换备用原因 = "超时" | "5xx" | "429";

/** 当前设置的备用模型名；没设（或只有空白）返回 null */
export function 备用模型名(): string | null {
  return process.env.LLM_FALLBACK_MODEL?.trim() || null;
}

/** 这个错该不该换备用模型；该换返回原因类型，不该换返回 null */
export function 换备用的原因(e: unknown, opts: { signal?: AbortSignal; 不重发?: true; 总截止?: number }): 换备用原因 | null {
  if (opts.signal?.aborted || opts.不重发 || 到截止(opts)) return null;
  if (e instanceof Error && e.name === "TimeoutError") return "超时";
  const status = e && typeof e === "object" ? (e as { status?: unknown }).status : undefined;
  if (typeof status !== "number") return null;
  if (status === 429) return "429";
  if (status >= 500 && status <= 599) return "5xx";
  return null;
}

/**
 * 备用至少给多久（T-0869）。原来一律保底 15 秒：默认调用（60 秒、4000 token）主模型先用掉 45 秒，长的（8000）先用满整份，
 * 备用只剩 15 秒，多半写不完。按调用方要的输出长度给：
 *   短（≤2000）：仍是保底 15 秒，和主模型短输出一趟等的一样（正常几秒回）。不加长：飞书「再总结」外层只等 60 秒，
 *     现在最多 3（取我方）+ 15 + 15 + 15 = 48 秒，再加就撞上了。
 *   中（≤4000）：45 秒，和主模型这一档一趟等的一样（正常 9–14 秒）。默认调用整次最多 45 + 45 = 90 秒。
 *   长（>4000）：90 秒。单次最长的主模型给 180 秒（录音整理重试），180 + 90 = 270，留在反代 300 秒之内。
 * 只抬高「不够的」：总超时剩得更多就给剩的（解析 / 简报 120 秒，备用拿 75 秒，整次仍 120 秒）。
 */
export const 备用至少 = { 中输出: 45_000, 长输出: 90_000 };

/** 换到备用那一趟等多久。还剩 = 这次调用的总超时减已用；有总截止的，发的时候再往里收（llm.ts 发） */
export function 备用给多久(要多长: number, 还剩: number, 保底: number): number {
  return Math.max(还剩, 要多长 <= 2_000 ? 保底 : 要多长 <= 4_000 ? 备用至少.中输出 : 备用至少.长输出);
}

/**
 * 一个请求里连着调好几批的（粘贴整理）整个请求到哪一刻：反代 300 秒就断，断了连已整理好的那批也拿不回来。
 * 285 秒是硬的：过了不再发，每趟也只等到这一刻。没设备用 = 不限，和以前一样。
 */
export function 分批截止(): { 总截止?: number } {
  return 备用模型名() ? { 总截止: Date.now() + 285_000 } : {};
}
/** 新一批开始前至少要剩这么久，不够就先把做好的交回去，剩下的再点一次接着做 */
export const 新一批至少剩 = 30_000;
/** 到总截止了没有（剩不足 1 秒也算到了：发出去只会白花一次钱） */
export function 到截止(o: { 总截止?: number }, 至少剩 = 1_000): boolean {
  return o.总截止 !== undefined && o.总截止 - Date.now() < 至少剩;
}
