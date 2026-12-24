/** 财务板块各处读之前判「这个人打不打得开这个项目」（T-1056）。和项目详情页同一套 能看项目：数据层在「按组织看客户」关着时不限定，单靠查得到不算数 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 带交接痕于 } from "@/lib/enterprise/offboard-trace";
import { 能看项目, 权限项目选, 带已加入, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";

export async function 打得开项目(me: 谁, org: 组织 | null, projectId: string): Promise<boolean> {
  if (!org) return false;
  const p = await 看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { id: true, ...权限项目选 } }));
  return !!p && 能看项目(me, await 带交接痕于(org, me.id, 带已加入(p)), org);
}
