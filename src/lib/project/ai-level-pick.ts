/** T-0662 项目页那一行放权档的数据：不是企业版、没装 / 没打开麦麦回空（整行不出现） */
import { 能力 } from "@/lib/capability";
import { 能力表 } from "@/lib/capability-data";
import { llmEnabled } from "@/lib/llm";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 放权档们, 读放权档, type 放权档 } from "@/lib/biz-core/ai-level-read";

export type 放权选项 = { 档: 放权档; 档们: readonly 放权档[]; 能改: boolean };

/** 能改 = 项目负责人那一档（同改放权档）且不在公海；切换视图时只看 */
export async function 读放权选项(projectId: string, 能改: boolean): Promise<放权选项 | undefined> {
  if (!能力(能力表.AI助手) || !(await llmEnabled())) return undefined;
  const 档 = await 读放权档(projectId);
  return 档 ? { 档, 档们: 放权档们, 能改: 能改 && !(await 视图中跳过()) } : undefined;
}
