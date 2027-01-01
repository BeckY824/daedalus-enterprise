import type { Prisma } from "@/generated/prisma";
import { 换负责人 } from "@/lib/project-core/owner-write";
import { 项目口 } from "@/packs/project-steps";
import { 验证中不能改派 } from "@/lib/project-core/lead-verify-guard";

/** 撤回合并：挪回 B 的项目回合并前的负责人（T-1437）；在公海、验证中、原负责人已停用的留给现在的人，记进没还原 */
export async function 还项目负责人(tx: Prisma.TransactionClient, id: string, 原: string, 操作人: string, 留下: (类: string, ids: string[], 原因: string) => void) {
  const p = await tx.project.findUniqueOrThrow({ where: { id }, select: { id: true, phase: true, node: true, result: true, ownerId: true, pooledAt: true } });
  if (p.ownerId === 原) return;
  const 不还 = p.pooledAt ? "项目现在在公海，负责人没有还回原来那位"
    : await 验证中不能改派(tx, id) ? "线索在验证中、不能改负责人，负责人没有还回原来那位"
    : (await tx.user.findUnique({ where: { id: 原 }, select: { active: true } }))?.active !== true ? "原负责人已停用，项目仍在现在的负责人名下"
    : null;
  if (不还) return 留下("项目", [id], 不还);
  // project/db 引着本文件，转让痕按需取
  const { 记转让 } = await import("@/lib/biz-core/owner-trace-write");
  await tx.project.update({ where: { id }, data: { ...换负责人(原) } });
  await 项目口.分到人补底价提醒(tx, [id]); // E-797
  await 记转让(tx, p, 操作人, p.ownerId || null, 原, "transfer", "撤回合并，回到合并前的负责人");
}
