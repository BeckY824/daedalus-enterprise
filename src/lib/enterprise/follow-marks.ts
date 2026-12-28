/** 沟通行上的两类标记（未计入原因 + AI 改有效）一起读：项目页 / 客户页记录列表共用，一次并行两个查询 */
import { 未计入原因们 } from "./meaningless-dup";
import { 读AI改有效们 } from "./ai-judge";
import type { 无效沟通原因 } from "./tri-state-quota";

export type 沟通标记 = { 未计入: Map<string, 无效沟通原因>; AI改有效: Set<string> };

export async function 沟通标记们(行们: readonly { id: string; content: string | null | undefined }[]): Promise<沟通标记> {
  const [未计入, AI改有效] = await Promise.all([未计入原因们(行们.map((f) => f.id)), 读AI改有效们(行们)]);
  return { 未计入, AI改有效 };
}

/** 序列化进一行：判成不算有效的带 未计入（原因），AI 改判有效的带 AI算有效 */
export const 标记字段 = (标: 沟通标记, id: string): { 未计入?: 无效沟通原因; AI算有效?: true } => ({
  ...(标.未计入.has(id) ? { 未计入: 标.未计入.get(id) } : {}),
  // 有未计入就不再说 AI 算有效（短句连着的第二条：AI 说认真，但不再认，T-1384）
  ...(标.AI改有效.has(id) && !标.未计入.has(id) ? { AI算有效: true as const } : {}),
});
