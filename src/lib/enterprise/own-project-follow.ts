/**
 * 只负责项目、看不到客户的人（T-0808）：在自己项目上记沟通、改自己 30 分钟内记的那条，和网页「记沟通」同一份判定（核沟通项目 / 本人限时改挡）。
 * 这里只认「这个项目是我负责的、没进公海、没删，客户还在」，能不能记、能不能改由那两份判；不给客户名、联系方式，也不放开客户资料。
 * 认不上一律回 null（调用方照旧说不在了），免得拿编号试出来有这位客户。
 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 项目不在公海 } from "@/lib/project/pool-cond";
import { 可记沟通项目们, 核沟通项目, 沟通要选项目话 } from "@/lib/project/follow-needs-project";
import { 企业版 } from "./switch";
import type { 谁 } from "./permissions";

type 我 = 谁 & { 视图由?: unknown };
export type 自己的项目 = { projectId: string; name: string };

/** 我负责、不在公海、挂在这位客户名下的项目。项目走限定读（回避期这些看不到的照旧看不到）；切换视图只读，不认 */
export async function 自己负责的项目(me: 我, customerId: string, projectId: string | null | undefined): Promise<自己的项目 | null> {
  if (!企业版() || me.视图由 || !customerId || !projectId) return null;
  const p = await prisma.project.findFirst({ where: { id: projectId, customerId, ownerId: me.id, ...项目不在公海, deletedAt: null }, select: { id: true, name: true } });
  if (!p || !(await 看全部(() => prisma.customer.count({ where: { id: customerId, deletedAt: null } })))) return null;
  return { projectId: p.id, name: p.name };
}

/** 我记的这条沟通挂在我负责的项目上（同上）；别人记的、没挂项目的不认 */
export async function 自己项目上我记的(me: 我, customerId: string, followUpId: string): Promise<自己的项目 | null> {
  const 挂 = await 看全部(() => prisma.followUpProject.findFirst({ where: { followUpId, followUp: { ownerId: me.id, customerId, deletedAt: null } }, select: { projectId: true } }));
  return 自己负责的项目(me, customerId, 挂?.projectId);
}

/** 记沟通卡（X³）挂哪个：卡上选了就核那一个；没选时我负责又能记的只有一个就挂它，几个要人选 */
export async function 记沟通卡的项目(me: 我, customerId: string, projectId?: string): Promise<自己的项目 | { 错: string } | null> {
  if (projectId) {
    const p = await 自己负责的项目(me, customerId, projectId);
    const 错 = p && (await 核沟通项目(me, customerId, projectId));
    return 错 ? { 错 } : p;
  }
  const 们 = await 我能记的(me, customerId);
  return 们.length > 1 ? { 错: 沟通要选项目话 } : 们[0] ?? null;
}

/** 出卡时卡上写谁：写项目名，不写客户名；几个的写头一个，具体哪个在卡上选 */
export async function 记沟通卡称呼(userId: string, customerId: string): Promise<string | null> {
  const me = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, role: true } });
  const 们 = me ? await 我能记的(me, customerId) : [];
  return 们.length > 1 ? `${们[0].name} 等 ${们.length} 个项目` : 们[0]?.name ?? null;
}

async function 我能记的(me: 我, customerId: string): Promise<自己的项目[]> {
  if (!企业版() || !customerId) return [];
  const 们 = await Promise.all((await 可记沟通项目们(me, customerId)).可记.map((p) => 自己负责的项目(me, customerId, p.id)));
  return 们.filter((p) => p !== null);
}
