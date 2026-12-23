/**
 * 市场复核 / 总管理终判判死的线索是终局，导入也改不回（T-0962）：和页面改节点同一个 复核判死拦，谁导都一样。
 * 销售初判判死的、项目合并的照旧能改；撤回导入是还原，调用方不来问。
 */
import type { Prisma } from "@/generated/prisma";
import { 复核判死拦 } from "../project/lead-verify-guard";
import { 企业版字典, 本套名 } from "../project/nodes";
import type { 失败明细 } from "./apply";

const 开头 = "阶段和状态没改：";

/** 目标 = 表里这条要的状态（没结局的是 OPEN）；和项目现在的结局一样、或项目没结束 = 不拦。拦 = 回原因 */
export async function 判死改不了(tx: Prisma.TransactionClient, id: string, 目标: unknown): Promise<string | null> {
  if (!目标) return null;
  const p = await tx.project.findUnique({ where: { id }, select: { result: true } });
  if (!p?.result || 本套名(String(目标), 企业版字典) === 本套名(p.result, 企业版字典)) return null;
  const 话 = await 复核判死拦(tx, id);
  return 话 && 开头 + 话;
}

/** 试跑报告顶上的提醒：同一个原因一句，写明是哪几行 */
export function 判死没写提醒(明细: 失败明细[]): string[] {
  const 组 = new Map<string, string[]>();
  for (const x of 明细) if (x.原因.startsWith(开头)) 组.set(x.原因, [...(组.get(x.原因) ?? []), `${x.出处 ? `${x.出处} ` : ""}${x.行号 ? `第 ${x.行号} 行` : x.外部ID}`]);
  return [...组].map(([因, 行]) => `有 ${行.length} 个项目${因}；其余格照写（${行.slice(0, 10).join("、")}${行.length > 10 ? " 等" : ""}）`);
}
