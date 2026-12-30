import type { AiFeature } from "../ai-usage";

/**
 * AI 次数闸门的位置。企业版不限次、不扣，直接跑里面的函数。
 * 只剩 src/app 里的 AI 入口还在引用；那边改成直接调用后整个文件删掉。
 */
export async function 带额度<T extends { ok: boolean }>(
  _用途: AiFeature,
  fn: () => Promise<T>,
  _opts: { 中断?: AbortSignal } = {},
): Promise<T | { ok: false; error: string }> {
  return fn();
}
