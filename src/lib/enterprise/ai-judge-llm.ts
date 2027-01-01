/** T-0532 真判官：走现有 LLM 中转（chatMessagesJSON，不新开密钥）。只发打码后的这条正文，不带任何名字 */
import { chatMessagesJSON, getLlmConfig } from "@/lib/llm";
import { 提示词系统按, 提示词用户, 解析判官回答, type 判官 } from "@/lib/biz-core/ai-judge";

export const 真判官: 判官 = async (正文, 超时, 原因) => 解析判官回答(await chatMessagesJSON(
  [{ role: "system", content: 提示词系统按(原因) }, { role: "user", content: 提示词用户(正文) }],
  { timeoutMs: 超时, maxTokens: 200, temperature: 0, feature: "other", 不重发: true },
));
/** 读不到配置（含读配置本身出错）= 当没配置：只影响提示用语和要不要复核，不能让保存沟通连带失败 */
export const AI可用 = async (): Promise<boolean> => { try { return (await getLlmConfig()) !== null; } catch { return false; } };
/** 读配置出错按没配置（不让落结论连带失败） */
export const 当前模型名 = async (): Promise<string | null> => { try { return (await getLlmConfig())?.model ?? null; } catch { return null; } };
