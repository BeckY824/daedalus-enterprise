/**
 * 签约负责人（企业版，T-1487）：签约业绩算进订单那一刻的负责人，之后怎么转都不变。
 * 读只走 签约归谁 / 签约归谁条件；写只在节点收口（node-write.ts）、导入直接建成订单（project-target.ts）。
 * 项目合并只收线索阶段的，这一列恒空，不用管。
 */
import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 分片 } from "@/lib/sql-chunk";

/** 这一单签约算谁的：记了签约负责人用它，没记（老订单、进订单时没人负责）用现在的负责人 */
export function 签约归谁(p: { signOwnerId: string | null; ownerId: string }): string {
  return p.signOwnerId ?? p.ownerId;
}

/** 签约算这几个人的项目。和 签约归谁 同一口径；带 OR，和别的条件合用时放进 AND */
export function 签约归谁条件(人们: readonly string[]): Prisma.ProjectWhereInput {
  const 或: Prisma.ProjectWhereInput[] = [];
  for (const 段 of 分片(人们)) 或.push({ signOwnerId: { in: 段 } }, { signOwnerId: null, ownerId: { in: 段 } });
  return 或.length ? { OR: 或 } : { id: { in: [] } };
}

/** 只认记了签约负责人的单（没记的旧单不算） */
export function 签约记着是(人们: readonly string[]): Prisma.ProjectWhereInput {
  const 或: Prisma.ProjectWhereInput[] = [];
  for (const 段 of 分片(人们)) 或.push({ signOwnerId: { in: 段 } });
  return 或.length ? { OR: 或 } : { id: { in: [] } };
}

/** 进订单时该记谁：在公海里、没负责人、挂占位账号的不记（空着，以后按现在的负责人算） */
export async function 当时的签约人(tx: Pick<Prisma.TransactionClient, "user">, p: { ownerId: string; pooledAt?: Date | null }): Promise<string | null> {
  if (!有规矩("看板") || !p.ownerId || p.pooledAt) return null;
  const u = await tx.user.findUnique({ where: { id: p.ownerId }, select: { email: true } });
  return u?.email === 无负责人占位邮箱 ? null : p.ownerId;
}

/** 换阶段时签约负责人怎么写：进订单写当时的负责人，划出订单清空，其余不动 */
export async function 换阶段签约人(
  tx: Pick<Prisma.TransactionClient, "user" | "project">, projectId: string, 从: { phase: string }, 到: { phase: string },
): Promise<{ signOwnerId?: string | null }> {
  if (!有规矩("看板") || (从.phase === "订单") === (到.phase === "订单")) return {};
  if (到.phase !== "订单") return { signOwnerId: null };
  const p = await tx.project.findUnique({ where: { id: projectId }, select: { ownerId: true, pooledAt: true } });
  return { signOwnerId: p ? await 当时的签约人(tx, p) : null };
}
