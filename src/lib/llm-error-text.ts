/** 模型接口报错换成给人看的话。从 llm.ts 拆出来（那边在文件行数基线里只减不增），内容没动 */

/**
 * 模型接口报错时给人看的那一句（2026-10-02 排查 AI B1）。
 *
 * 原来是「接口返回 402：{"error":{"message":"免费的 AI 次数已经用完…","type":"gateway_error"}}」整串摆到界面上，
 * 桌面端用户看不懂，也看不出该做什么。网关自己的报错正文是中文的那句 message，取出来；其余按状态码说人话。
 * 原文照旧进服务端日志（抹掉 Key 之后）。
 */
export function 旧网关上游状态(text: string): number | null {
  const match = /上游模型接口返回\s+(\d{3})[：:]/.exec(text);
  return match ? Number(match[1]) : null;
}

export function AI报错人话(status: number, 正文: string): string {
  if (旧网关上游状态(正文)) return "AI 服务配置暂时不可用，请稍后再试；持续失败可从反馈联系我们";
  let 说: string | undefined;
  try {
    const j = JSON.parse(正文) as { error?: { message?: string } | string; message?: string };
    说 = typeof j.error === "string" ? j.error : j.error?.message ?? j.message;
  } catch {
    /* 不是 JSON */
  }
  const 中文 = 说 && /[\u4e00-\u9fa5]/.test(说) ? 说 : undefined;
  if (status === 402) return 中文 ?? "AI 次数用完了";
  if (status === 401 || status === 403) return 中文 ?? "AI 登录凭据失效了，请在设置里退出登录再登录一次";
  if (status === 429) return 中文 ?? "问得太快了，稍等一会儿再试";
  if (status >= 500) {
    console.warn(`[llm] 上游 ${status}：${正文.slice(0, 300)}`);
    return "AI 服务暂时不可用，稍后再试";
  }
  if (中文) return 中文;
  console.warn(`[llm] 接口返回 ${status}：${正文.slice(0, 300)}`);
  return `AI 接口没接受这次请求（${status}），稍后再试；一直这样请从「反馈」告诉我们`;
}
