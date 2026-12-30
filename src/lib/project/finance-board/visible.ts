/** 财务板块各处读之前判「这个人打不打得开这个项目」（T-1056）。和项目详情页同一套 能看项目：数据层在「按组织看客户」关着时不限定，单靠查得到不算数 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 全部里的一行 } from "@/lib/project/request-rows";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 带交接痕于 } from "@/lib/enterprise/offboard-trace";
import { 能看项目, 权限项目选, 带已加入, type 谁 } from "@/lib/enterprise/permissions";
import type { 组织 } from "@/lib/enterprise/org-core";

type 库 = Pick<Prisma.TransactionClient, "project" | "projectNodeLog">;

export async function 打得开项目(me: 谁, org: 组织 | null, projectId: string, db: 库 = prisma): Promise<boolean> {
  if (!org) return false;
  const p = await 全部里的一行(db, "打得开", projectId, () => 看全部(() => db.project.findUnique({ where: { id: projectId }, select: { id: true, ...权限项目选 } })));
  return !!p && 能看项目(me, await 带交接痕于(org, me.id, 带已加入(p), db), org);
}

/** 名单里打得开这个项目的人：带项目名的通知、拦的话里点名都先过它。在事务里调要传 tx：事务占着唯一连接，走全局连接会等自己 */
export async function 打得开的<T extends 谁>(org: 组织 | null, 人们: readonly T[], projectId: string, db: 库 = prisma): Promise<T[]> {
  const 出: T[] = [];
  for (const u of 人们) if (await 打得开项目(u, org, projectId, db)) 出.push(u);
  return 出;
}

/** 先发单里「谁追」还追得了的那些单：在职、打得开项目。催款通知和发货卡上写的名字用同一份（T-1616） */
export async function 还能追的(org: 组织, 单们: readonly { id: string; projectId: string; chasedById: string | null }[]): Promise<Set<string>> {
  const 有的 = 单们.filter((s) => s.chasedById && org.成员.has(s.chasedById));
  const 角色 = new Map((await 分段查([...new Set(有的.map((s) => s.chasedById!))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, role: true } }))).map((u) => [u.id, u.role]));
  const 出 = new Set<string>();
  for (const s of 有的) if (await 打得开项目({ id: s.chasedById!, role: 角色.get(s.chasedById!) ?? "" }, org, s.projectId)) 出.add(s.id);
  return 出;
}
