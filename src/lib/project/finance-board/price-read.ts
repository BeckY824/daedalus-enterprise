/** 【最小实现】读改价记录：只给负责人、财务（含系统管理员）。合并时用另一单写的那份（名字和用法一样） */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import type { 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";
import { 财务板块开着 } from "./switch";
import { 能看建议价 } from "./price-rules";

export async function 改价记录们(projectId: string, me: 谁, org: 组织 | null) {
  if (!财务板块开着()) return [];
  const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { ownerId: true, pooledAt: true } }));
  if (!p || !能看建议价(me, p, org)) return [];
  return 看全部(() => prisma.entPriceLog.findMany({ where: { projectId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }] }));
}
