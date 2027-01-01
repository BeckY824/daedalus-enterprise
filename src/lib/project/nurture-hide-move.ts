/**
 * 隐藏潜客培育（M-节点-12 ③，Even E-789 四）：已停在「线索·潜客培育」的在推项目一次性挪到「线索·线索验证」。
 *
 * Even 要求「要开之前先发清单给我」，所以挪动不随开关自动执行：
 *   1. 清单（挪动清单）只读：设置里「将挪动 N 个项目」、scripts/nurture-move-list.ts 同一口径（项目号 = 项目 id、负责人 id，不出客户名）；
 *   2. 确认后才挪（确认挪动）：调用方传确认时看到的个数，现算的对不上（清单之后又变了）就一个都不挪；
 *   3. 一笔事务：条件再带一遍、逐个留一行节点变更（理由 = 挪动理由），重复点只挪「还停在潜客培育」的，已挪走的不会再挪、不重复留痕；
 *   4. 开关关回只恢复显示，不回挪。
 * 在推 = 没结局、不在公海、没删；仅记录用来源的不算在推（X-147），不挪、停在潜客培育。待分配 / 待认领的标记不动（awaitAssignAt 一格不写）。
 */
import type { Prisma } from "@/generated/prisma";
import { 仅记录用来源 } from "@/lib/project-core/system-created";
import { 批量改项目节点 } from "@/lib/biz-core/node-write";
import type { 撤用库 } from "@/lib/project-core/nurture-plan";
import { 分段查, 分段写 } from "@/lib/sql-chunk";
import { createHash } from "node:crypto";
import { 培育计划来源 } from "@/lib/project-core/nurture-plan";

export const 挪动从 = "潜客培育";
export const 挪动到 = "线索验证";
export const 挪动理由 = "隐藏潜客培育，一次性挪到线索验证";

/** 要挪的项目条件（潜客培育没有旧名，只认这一个节点名；见 stage-dict.ts 企业版旧名换新名） */
export function 挪动条件(): Prisma.ProjectWhereInput {
  return {
    phase: "线索", node: 挪动从, result: null, pooledAt: null, deletedAt: null,
    OR: [{ source: null }, { source: { not: 仅记录用来源 } }],
  };
}

/** 清单指纹：排好序的项目号拼起来算 sha256（确认时事务内重算，对不上就一个都不挪，防「个数没变、人换了」） */
export function 清单指纹(ids: readonly string[]): string {
  return createHash("sha256").update([...ids].sort().join("\n")).digest("hex");
}

export type 挪动清单 = { 个数: number; 指纹: string; 转普通计划数: number; 项目们: { 项目号: string; 负责人: string }[] };

type 读库 = Pick<Prisma.TransactionClient, "project" | "followPlan">;

/** 只读清单：项目号（id）和负责人 id，按项目号排；不出客户名、项目名 */
export async function 挪动清单of(db: 读库): Promise<挪动清单> {
  const ps = await db.project.findMany({ where: 挪动条件(), select: { id: true, ownerId: true }, orderBy: { id: "asc" } });
  // 这些项目名下还没完成的自动培育计划：挪动时转成普通跟进计划保留（Even ④「用跟进计划 / 待办代替」），清单里先告诉
  const 转 = (await 分段查(ps.map((p) => p.id), (段) => db.followPlan.findMany({ where: { projectId: { in: 段 }, autoBy: 培育计划来源, done: false }, select: { id: true } }))).length;
  return { 个数: ps.length, 指纹: 清单指纹(ps.map((p) => p.id)), 转普通计划数: 转, 项目们: ps.map((p) => ({ 项目号: p.id, 负责人: p.ownerId })) };
}

/** 在事务里挪；确认个数不等于现算的个数 = 不挪（返回 changed false）。返回挪了的项目 id */
export async function 挪动潜客培育(
  tx: Pick<Prisma.TransactionClient, "project" | "projectNodeLog"> & 撤用库, 操作人: string, 确认个数: number, 确认指纹: string,
): Promise<{ ok: true; 挪了: string[]; 转了计划: number } | { ok: false; 现有: number }> {
  const ps = await tx.project.findMany({ where: 挪动条件(), select: { id: true }, orderBy: { id: "asc" } });
  if (ps.length !== 确认个数 || 清单指纹(ps.map((p) => p.id)) !== 确认指纹) return { ok: false, 现有: ps.length };
  const ids = ps.map((p) => p.id);
  // 先把自动培育计划转成普通跟进计划（autoBy 清空），批量改项目节点 里「离开潜客培育撤自动培育计划」就撤不到它们
  const 转了计划 = (await 分段写(ids, (段) => tx.followPlan.updateMany({ where: { projectId: { in: 段 }, autoBy: 培育计划来源, done: false }, data: { autoBy: null } }))).count;
  await 分段查(ids, async (段) => {
    await 批量改项目节点(tx, { ids: 段, 从: { phase: "线索", node: 挪动从 }, 到节点: 挪动到, 操作人, reason: 挪动理由 });
    return [] as string[];
  });
  return { ok: true, 挪了: ids, 转了计划 };
}
