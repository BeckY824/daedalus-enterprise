// 总结与原文的拆分（纯函数，浏览器和服务端都能引；不依赖 llm）
export const 原文分隔 = "—— 聊天原文（默认收起）——";

/** 拆正文：分隔线之前是总结，之后是原文；没有分隔线整段当原文 */
export function 拆正文(正文: string): { 总结: string; 原文: string } {
  const i = 正文.indexOf(`\n${原文分隔}\n`);
  if (i < 0) return { 总结: "", 原文: 正文 };
  return { 总结: 正文.slice(0, i).trim(), 原文: 正文.slice(i + 原文分隔.length + 2) };
}

