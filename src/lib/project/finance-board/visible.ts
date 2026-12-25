/** 财务板块各处读之前判「这个人打不打得开这个项目」（T-1056）。和项目详情页同一套 能看项目：数据层在「按组织看客户」关着时不限定，单靠查得到不算数 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 带交接痕于 } from "@/lib/enterprise/offboard-trace";
import { 能看项目, 权限项目选, 带已加入, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";

type 库 = Pick<Prisma.TransactionClient, "project" | "projectNodeLog">;

export async function 打得开项目(me: 谁, org: 组织 | null, projectId: string, db: 库 = prisma): Promise<boolean> {
  if (!org) return false;
  const p = await 看全部(() => db.project.findUnique({ where: { id: projectId }, select: { id: true, ...权限项目选 } }));
  return !!p && 能看项目(me, await 带交接痕于(org, me.id, 带已加入(p), db), org);
}

/** 名单里打得开这个项目的人：带项目名的通知、拦的话里点名都先过它。在事务里调要传 tx：事务占着唯一连接，走全局连接会等自己 */
export async function 打得开的<T extends 谁>(org: 组织 | null, 人们: readonly T[], projectId: string, db: 库 = prisma): Promise<T[]> {
  const 出: T[] = [];
  for (const u of 人们) if (await 打得开项目(u, org, projectId, db)) 出.push(u);
  return 出;
}
