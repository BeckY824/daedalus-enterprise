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
export function 换备用的原因(e: unknown, opts: { signal?: AbortSignal; 不重发?: true }): 换备用原因 | null {
  if (opts.signal?.aborted || opts.不重发) return null;
  if (e instanceof Error && e.name === "TimeoutError") return "超时";
  const status = e && typeof e === "object" ? (e as { status?: unknown }).status : undefined;
  if (typeof status !== "number") return null;
  if (status === 429) return "429";
  if (status >= 500 && status <= 599) return "5xx";
  return null;
}
