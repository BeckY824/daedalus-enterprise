/**
 * AI 断线重试：只用在「还没写任何东西」的那一步（runAgent 出卡）。写入步骤不许套它。
 * 只认网络 / 中断 / 超时类错误；业务错误（AI 没启用、点数不足、格式看不懂、被截断…）不重试。
 */

const 网络话 = /连不上 AI 服务|断了（网络不稳）|AI 响应超时|fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up|UND_ERR|Incomplete stream/i;

export function 是断线类错误(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  if (e.name === "AbortError") return false; // 人点了停，不重来
  if (e.name === "TimeoutError") return true;
  const code = (e as { code?: unknown }).code;
  if (typeof code === "string" && /^(ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR_.*)$/.test(code)) return true;
  return 网络话.test(e.message);
}

/** 整次重跑 1 次（共最多 2 次）；第二次仍错就把第二次的错抛出去 */
export async function 断线重试一次<T>(跑: () => Promise<T>): Promise<T> {
  try {
    return await 跑();
  } catch (e) {
    if (!是断线类错误(e)) throw e;
    return await 跑();
  }
}
