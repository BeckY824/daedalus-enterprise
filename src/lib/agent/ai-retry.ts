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

export const 重试总限毫秒 = 120_000;

/**
 * 整次重跑 1 次（共最多 2 次）；第二次仍错就把第二次的错抛出去。
 * 总时限：第一次就耗掉了总限 = 不重跑；重跑最多只给剩下的时间，超了当超时抛（不让飞书串行队列被一条消息拖太久）。钟可注入。
 */
export async function 断线重试一次<T>(跑: () => Promise<T>, 选项: { 总限毫秒?: number; 钟?: () => number } = {}): Promise<T> {
  const 钟 = 选项.钟 ?? Date.now;
  const 限 = 选项.总限毫秒 ?? 重试总限毫秒;
  const 起 = 钟();
  try {
    return await 跑();
  } catch (e) {
    if (!是断线类错误(e)) throw e;
    const 余 = 限 - (钟() - 起);
    if (余 <= 0) throw e;
    let 表: ReturnType<typeof setTimeout> | undefined;
    const 到点 = new Promise<never>((_, 拒) => {
      表 = setTimeout(() => 拒(Object.assign(new Error("AI 响应超时"), { name: "TimeoutError" })), 余);
    });
    try {
      return await Promise.race([跑(), 到点]);
    } finally {
      clearTimeout(表);
    }
  }
}
