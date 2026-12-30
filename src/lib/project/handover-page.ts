/** 项目页要的两样（T-1777）：本人转要不要先审核，和正在单独移交的那一笔。企业版门在调用处 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 在路上条件, 待审核 } from "@/lib/enterprise/handover-db";
import { 审核人们, 自己转不另审 } from "@/lib/enterprise/handover-review";
import { 是系统管理员of, type 组织 } from "@/lib/enterprise/org-core";
import { 本人要移交 } from "./handover";
import type { 转法, 项目移交行 } from "@/lib/enterprise/project-handover-text";

export async function 项目转让两样(org: 组织, 我: string, p: { id: string; ownerId: string; pooledAt: Date | null }, 能转: boolean): Promise<{ 转让要?: 转法; 移交中?: 项目移交行 }> {
  const 行 = p.pooledAt ? null : await 项目移交中(p.id, 我, org);
  return {
    ...(能转 && 本人要移交(org, 我, p) ? { 转让要: 自己转不另审(org, 我) ? "直接确认" as const : "先审核" as const } : {}),
    ...(行 ? { 移交中: 行 } : {}),
  };
}

/** 这个项目单独移交、还没走完的那一笔（T-1777）；企业版门在调用处。能打开这个项目的人都看得到在等谁，撤回只给发起人和系统管理员 */
export async function 项目移交中(项目id: string, 我: string, org: 组织): Promise<项目移交行 | null> {
  const h = await prisma.entHandover.findFirst({
    where: { kind: "转让", status: 在路上条件, customerIds: "[]", projectIds: { contains: JSON.stringify(项目id) } },
    orderBy: { createdAt: "desc" }, select: { id: true, fromUserId: true, toUserId: true, byUserId: true, reviewerId: true, projectIds: true, status: true },
  });
  if (!h) return null;
  const 审 = h.status === 待审核 ? await 审核人们(org, h) : [];
  const 名 = new Map((await 分段查([h.toUserId, ...审], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  return {
    id: h.id, 给: 名.get(h.toUserId) ?? "（已删除的成员）", 位数: (JSON.parse(h.projectIds) as unknown[]).length, 能撤: h.byUserId === 我 || 是系统管理员of(org, 我),
    ...(h.status === 待审核 ? { 审核中: true as const, 审核人: 审.flatMap((u) => 名.get(u) ?? []) } : {}),
  };
}
