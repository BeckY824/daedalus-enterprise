/**
 * 新线索（项目）分配时「别人先分好了」的判断和那句话（1214A p1 从 assign-actions.ts 拆出）：
 * 不覆盖；话里带上现在的负责人；末句按看的人能不能转让项目分两种（能：去项目详情转让；转不了：新线索页点「改派」）。
 * 仍是待分配（负责人那格只是建的人占着）= 谁也没被分给，用通用那句
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import type { SessionUser } from "@/lib/auth";
import type { 组织 } from "@/lib/biz-core/org";
import { 能转让项目, type 权限项目 } from "@/lib/biz-core/permissions";

export const 已被分配的话 = "这条线索已被分配：刚才有人先分走了，刷新看看现在在谁名下";
export type 已被分配结果 = { ok: false; error: string; 已被分配: true };
export const 已被分配: 已被分配结果 = { ok: false, error: 已被分配的话, 已被分配: true };

export async function 已被分配之后(
  tx: Prisma.TransactionClient | typeof prisma, p: { ownerId: string | null; awaitAssignAt?: Date | null; pooledAt?: Date | null }, 我?: { me: SessionUser; org: 组织; p: 权限项目 },
): Promise<已被分配结果> {
  if (!p.ownerId || (p.awaitAssignAt && !p.pooledAt)) return 已被分配;
  const 名 = (await tx.user.findUnique({ where: { id: p.ownerId }, select: { name: true } }))?.name;
  if (!名) return 已被分配;
  const 能转 = !我 || 能转让项目(我.me, 我.p, 我.org);
  return { ok: false, error: `这条新线索已被分配：刚被分给「${名}」，没有覆盖；刷新看看，${能转 ? "要改派请在项目详情里转让" : "要改派请在新线索页点「改派」重新指定"}`, 已被分配: true };
}

/** 界面看到的是待分配、库里已不是（接手人没变也算）。没带 原待分配 = 不判（老界面） */
export async function 待分配已被分走(哪条: { projectId?: string }, 原待分配: boolean | undefined, 我: { me: SessionUser; org: 组织 }): Promise<已被分配结果 | null> {
  if (原待分配 !== true || 哪条.projectId === undefined) return null;
  const p = await prisma.project.findFirst({ where: { id: 哪条.projectId }, select: { ownerId: true, creatorId: true, awaitAssignAt: true, pooledAt: true, bizLine: true } });
  if (!p || p.awaitAssignAt || p.pooledAt) return null;
  return 已被分配之后(prisma, p, { ...我, p });
}
