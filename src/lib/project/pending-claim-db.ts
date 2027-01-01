/** 待认领的读库那几个小函数（口径见 pending-claim.ts）：列表角标逐行判、单个项目进手前判、按人数「待认领 N」 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 补建批次 } from "@/lib/project-core/system-created";
import { 待认领条件 } from "@/lib/project-core/pending-claim";
import { 导入待办类们 } from "@/lib/project-core/import-history";
import { 看全部 } from "../team-scope";
import { 还在走 } from "@/lib/project-core/pending-claim-db";

type 库 = Pick<Prisma.TransactionClient, "project">;

/** 一批项目里哪些是待认领的（只对 importBatch 是补建批次、或 importTodo 标了「待认领」的才查库，其余直接不是；公海、已结局、回收站的不算）。传进来的行要带 id、importBatch、importTodo */
export async function 待认领的ids(rows: readonly { id: string; importBatch?: string | null; importTodo?: string | null }[], db: 库 = prisma): Promise<Set<string>> {
  const ids = rows.filter((r) => r.importBatch === 补建批次 || r.importTodo === 导入待办类们.待认领 || r.importTodo === 导入待办类们.卡着待认领).map((r) => r.id);
  if (!ids.length) return new Set();
  const 中 = await 看全部(() => db.project.findMany({ where: { id: { in: ids }, ...还在走, ...待认领条件() }, select: { id: true } }));
  return new Set(中.map((x) => x.id));
}
