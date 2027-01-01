/** 待认领的读库那几个小函数（口径见 pending-claim.ts）：列表角标逐行判、单个项目进手前判、按人数「待认领 N」 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 补建批次 } from "@/lib/project-core/system-created";
import { 待认领条件 } from "@/lib/project-core/pending-claim";
import { 导入待办类们 } from "@/lib/project-core/import-history";
import { 看全部 } from "../team-scope";
import { 算持有底 } from "./db";

type 库 = Pick<Prisma.TransactionClient, "project">;

/** 「还在走」：没结局、不在公海、不在回收站。公海 / 已结局 / 回收站里的补建项目不带待认领小标，也不进「待认领 N」 */
export const 还在走 = { result: null, pooledAt: null, deletedAt: null } satisfies Prisma.ProjectWhereInput;

/** 一批项目里哪些是待认领的（只对 importBatch 是补建批次、或 importTodo 标了「待认领」的才查库，其余直接不是；公海、已结局、回收站的不算）。传进来的行要带 id、importBatch、importTodo */
export async function 待认领的ids(rows: readonly { id: string; importBatch?: string | null; importTodo?: string | null }[], db: 库 = prisma): Promise<Set<string>> {
  const ids = rows.filter((r) => r.importBatch === 补建批次 || r.importTodo === 导入待办类们.待认领 || r.importTodo === 导入待办类们.卡着待认领).map((r) => r.id);
  if (!ids.length) return new Set();
  const 中 = await 看全部(() => db.project.findMany({ where: { id: { in: ids }, ...还在走, ...待认领条件() }, select: { id: true } }));
  return new Set(中.map((x) => x.id));
}

/** 每人待认领几个（负责人在 ownerIds 里、还在走：没结局、不在公海、线索 / 商机阶段，同 算持有 去掉待认领那条）；不给 ownerIds = 全部有负责人的 */
export async function 各人待认领数(ownerIds?: readonly string[], db: Pick<Prisma.TransactionClient, "project"> = prisma): Promise<Record<string, number>> {
  const 组 = await 看全部(() => db.project.groupBy({
    by: ["ownerId"],
    where: { ...(ownerIds ? { ownerId: { in: [...ownerIds] } } : {}), ...算持有底, ...待认领条件() },
    _count: { _all: true },
  }));
  const 数: Record<string, number> = {};
  for (const g of 组) if (g.ownerId) 数[g.ownerId] = g._count._all;
  return 数;
}
