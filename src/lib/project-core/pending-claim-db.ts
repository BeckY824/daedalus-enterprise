/** 从 lib/project/pending-claim-db 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import { 待认领条件 } from "@/lib/project-core/pending-claim";
import { 看全部 } from "@/lib/team-scope";
import { 算持有底 } from "@/lib/project-core/db";

/** 「还在走」：没结局、不在公海、不在回收站。公海 / 已结局 / 回收站里的补建项目不带待认领小标，也不进「待认领 N」 */
export export const 还在走 = { result: null, pooledAt: null, deletedAt: null } satisfies Prisma.ProjectWhereInput;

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
