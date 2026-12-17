/** T-0532 真判官：走现有 LLM 中转（chatMessagesJSON，不新开密钥）。只发打码后的这条正文，不带任何名字 */
import { chatMessagesJSON, getLlmConfig } from "@/lib/llm";
import { 提示词系统, 提示词用户, 解析判官回答, type 判官 } from "./ai-judge";

export const 真判官: 判官 = async (正文, 超时) => 解析判官回答(await chatMessagesJSON(
  [{ role: "system", content: 提示词系统 }, { role: "user", content: 提示词用户(正文) }],
  { timeoutMs: 超时, maxTokens: 200, temperature: 0, feature: "other", 不重发: true },
));
export const AI可用 = async (): Promise<boolean> => (await getLlmConfig()) !== null;
export const 当前模型名 = async (): Promise<string | null> => (await getLlmConfig())?.model ?? null;
