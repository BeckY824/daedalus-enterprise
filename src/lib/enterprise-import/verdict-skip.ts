/**
 * 市场复核 / 总管理终判判死的线索是终局，导入也改不回（T-0962）：和页面改节点同一个 复核判死拦，谁导都一样。
 * 销售初判判死的、项目合并的照旧能改；撤回导入是还原，调用方不来问。
 */
import type { Prisma } from "@/generated/prisma";
import { 复核判死拦 } from "@/lib/biz-core/lead-verify-guard";
import { 企业版字典, 本套名 } from "@/lib/project-core/nodes";
import { 判死开头 as 开头 } from "./cell-skip";
import type { 失败明细 } from "./apply";
import type { 实体 } from "./types";

/** 目标 = 表里这条要的状态（没结局的是 OPEN）；和项目现在的结局一样、或项目没结束 = 不拦。拦 = 回原因 */
export async function 判死改不了(tx: Prisma.TransactionClient, id: string, 目标: unknown): Promise<string | null> {
  if (!目标) return null;
  const p = await tx.project.findUnique({ where: { id }, select: { result: true } });
  if (!p?.result || 本套名(String(目标), 企业版字典) === 本套名(p.result, 企业版字典)) return null;
  const 话 = await 复核判死拦(tx, id);
  return 话 && 开头 + 话;
}

/**
 * 撤回导入途中项目改回来跟客户（T-0985）：撤回之后才被复核 / 终判判死的，位置那几格不写回，别的格（负责人等）照写。
 * 写回里带着状态的不管：那是导入自己改过结局、撤回时还原过的（撤回后结局又变了的，前面「撤回之后又改过」已经拦下）
 * 没写回的格从这行导入记录的 written 里去掉（T-0986）：不然恢复这批后再撤，位置对不上会当成「导入之后又改过」整条留下，负责人不跟客户退
 */
export async function 判死不挪位置<T extends Record<string, unknown>>(tx: Prisma.TransactionClient, id: string, 写回: T, 行: { id: string; written: string }): Promise<T> {
  if ("status" in 写回 || !("stage" in 写回 || "closedAt" in 写回) || !(await 判死改不了(tx, id, "OPEN"))) return 写回;
  const 去位置 = <V extends Record<string, unknown>>(v: V) => Object.fromEntries(Object.entries(v).filter(([k]) => k !== "stage" && k !== "closedAt")) as V;
  await tx.entImportRow.update({ where: { id: 行.id }, data: { written: JSON.stringify(去位置(JSON.parse(行.written) as Record<string, unknown>)) } });
  return 去位置(写回);
}

/** 「没写进去的」明细已经记满：判死的合并成一条，写这一批的总数（前面逐条列过的也算）；不是判死的回 false，不记 */
export function 并判死(们: 失败明细[], 实体: 实体, 原因: string): boolean {
  if (!原因.startsWith(开头)) return false;
  const i = 们.findIndex((x) => x.判死数 !== undefined);
  const 数 = (i < 0 ? 们.filter((x) => x.原因.startsWith(开头)).length : 们[i].判死数!) + 1;
  const 条: 失败明细 = { 实体, 外部ID: "多个项目", 原因: `${开头}这一批共 ${数} 个项目的线索已经判了无效线索，是终局（明细记满了，没逐条列全）`, 判死数: 数 };
  if (i < 0) 们.push(条); else 们[i] = 条;
  return true;
}

/** 试跑没演成时跟在提醒后面的那句；这次没有项目要写 = 空 */
export const 没查判死话 = (待写: { 实体: 实体 }[]) =>
  待写.some((w) => w.实体 === "opportunity") ? "。也没逐条查哪些项目的线索已经判死：正式导入时会跳过这些项目的阶段和状态，并列出原因" : "";

/** 试跑报告顶上的提醒：同一个原因一句，写明是哪几行；明细记满了再加一句总数 */
export function 判死没写提醒(明细: 失败明细[]): string[] {
  const 组 = new Map<string, string[]>();
  for (const x of 明细) if (x.判死数 === undefined && x.原因.startsWith(开头)) 组.set(x.原因, [...(组.get(x.原因) ?? []), `${x.出处 ? `${x.出处} ` : ""}${x.行号 ? `第 ${x.行号} 行` : x.外部ID}`]);
  const 句们 = [...组].map(([因, 行]) => `有 ${行.length} 个项目${因}；其余格照写（${行.slice(0, 10).join("、")}${行.length > 10 ? " 等" : ""}）`);
  return [...句们, ...明细.filter((x) => x.判死数 !== undefined).map((x) => x.原因)];
}
