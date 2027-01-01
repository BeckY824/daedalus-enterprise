import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { 组织 } from "@/lib/project-core/org-core";
import { 虚线上级只读改派, 虚线上级只读转让话 } from "@/lib/biz-core/permissions";

/**
 * 虚线上级只读（E-1226 二）：新线索（项目）已有负责人、不在公海、不是待分配（= 已分给人）时，对负责人只是虚线上级的人不能改派 / 重新分配（和转让同一条：只能看）。
 * 公海里的、待分配的、没负责人的照旧能分；系统管理员、市场管理（P-转-40）、实线直属上级、本线总管理照旧（判定在 permissions.ts 虚线上级只读改派）。
 * 不挡的是系统动作：定时分配、超时转出、重复咨询转出这几条是系统按设置在分，不是某个人在改别人的下属名下的线索，不走这里。
 * 只挡「点了换负责人」的这几个口子：分配线索、自动分配线索、批量自动分配。回话 = 现成的 虚线上级只读转让话；不拦 = null
 */
export async function 虚线只读挡(me: SessionUser, org: 组织, projectId: string): Promise<string | null> {
  const p = await prisma.project.findFirst({ where: { id: projectId }, select: { ownerId: true, pooledAt: true, awaitAssignAt: true } });
  if (!p || !p.ownerId || p.pooledAt || p.awaitAssignAt) return null;
  return 虚线上级只读改派(me, p.ownerId, org) ? 虚线上级只读转让话 : null;
}
