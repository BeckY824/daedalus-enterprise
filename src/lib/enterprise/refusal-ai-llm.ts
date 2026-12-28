/** T-1334 丁的真模型出口，同 ai-judge-llm.ts（chatMessagesJSON，用量由它记）。回 true = 客户明确整件事不做了 */
import { chatMessagesJSON } from "@/lib/llm";
import { 拒绝提示词系统, 拒绝提示词用户, 解析拒绝回答 } from "./refusal-ai";

export const 真拒绝判官 = async (正文: string, 超时毫秒: number): Promise<boolean> => 解析拒绝回答(await chatMessagesJSON(
  [{ role: "system", content: 拒绝提示词系统 }, { role: "user", content: 拒绝提示词用户(正文) }],
  { timeoutMs: 超时毫秒, maxTokens: 200, temperature: 0, feature: "other", 不重发: true },
));
