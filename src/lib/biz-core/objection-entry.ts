/** 撤销提示「有争议走异议」的判断（从 objection 拆出来） */
import { prisma } from "@/lib/prisma";
import { 合并异议类, 异议可提, 异议待裁定 } from "@/lib/biz-core/objection-core";

/** 撤销提示用：有行就给出 id，并标明是不是已经提过、在等裁定 */
export type 项目异议口 = { id: string; 待裁定: boolean };

/**
 * 撤销提示「有争议走异议」要不要出：这位用户对这个项目有没有此刻还有用的异议行（待裁定，或可提且没过期）。
 * 转让类行 projectId = 被随客户转走的项目。合并类只认被并走的项目（targetKey）：留下项目那头的提示讲的是拿回留下的项目，不能链到「被并入」那一行。
 * 没有 = null
 */
export async function 项目异议入口of(userId: string, projectId: string, 现在: Date = new Date()): Promise<项目异议口 | null> {
  const r = await prisma.entTransferObjection.findFirst({
    where: {
      objectorUserId: userId,
      OR: [{ kind: "项目", projectId }, { kind: 合并异议类, targetKey: projectId }],
      AND: [{ OR: [{ status: 异议待裁定 }, { status: 异议可提, expiresAt: { gte: 现在 } }] }],
    },
    orderBy: { createdAt: "desc" }, select: { id: true, status: true },
  });
  return r ? { id: r.id, 待裁定: r.status === 异议待裁定 } : null;
}
