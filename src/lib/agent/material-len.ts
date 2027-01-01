/** T-1828：给 X³ 的材料按段记字数。只出段名和数字，不带原文、客户名、id。 */
import type { ToolMessage } from "../llm";
import type { HistoryTurn } from "./material";

/** 收最后发出去的那份 messages（[系统提示, 提问, …工具来回]）和拼它用的各段 */
export function 材料字数(
  messages: ToolMessage[],
  料: { 页面上下文?: string; 个人习惯?: string; 打法段?: string },
  history: HistoryTurn[] | undefined,
  question: string,
) {
  const 系统 = String(messages[0]?.content ?? "");
  const 在系统里 = (段?: string) => (段 && 系统.includes(段) ? 段.length : 0);
  const 个人习惯 = 在系统里(料.个人习惯), 打法段 = 在系统里(料.打法段);
  const 对话 = (早: boolean) => (history ?? []).filter((h) => Boolean(h.早) === 早).reduce((n, h) => n + h.q.length + h.a.length, 0);
  // 原生协议的结果是 tool 消息；JSON 协议和直连的是「工具 X 的结果：」开头的 user 消息
  const 工具结果 = messages.slice(2).filter((m) => m.role === "tool" || (m.role === "user" && String(m.content).startsWith("工具 ")));
  return {
    系统提示固定部分: 系统.length - 个人习惯 - 打法段,
    个人习惯,
    打法段,
    页面说明: 料.页面上下文?.length ?? 0,
    早先对话: 对话(true),
    最近对话: 对话(false),
    这次的问题: question.length,
    工具结果合计: 工具结果.reduce((n, m) => n + String(m.content ?? "").length, 0),
  };
}

/** 一轮答完记一行；记不下来不影响回答 */
export function 记材料字数(...参: Parameters<typeof 材料字数>): void {
  try {
    console.info(`[agent] 材料字数 ${JSON.stringify(材料字数(...参))}`);
  } catch {
    // 只是量一量，丢一行没关系
  }
}
