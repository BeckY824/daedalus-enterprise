/**
 * 记沟通写下一步时，同事刚改过的那件别盖没了（T-1472）。
 * 出卡、开表单时带上「当时看到的下一步」（下一步版of：只有指纹，不带原文），写的那一刻在同一个事务里和库里现在的比：
 * 一样 = 没人动过，照旧直接换；不一样才算撞上，把库里现在的那件另记成客户跟进计划。没带、换过密钥认不出的照旧。
 * 只用传进来的 tx：回执那句（要查名字、打码）在提交以后拼，见 next-step-clash-note.ts。
 */
import type { Prisma } from "@/generated/prisma";
import { 能力 } from "@/lib/capability";
import { 下一步变了, 同事那件还在 } from "@/lib/enterprise/follow-next-step";
import { calendarDay, parseScheduleDate } from "@/lib/schedule-date";
import { 看全部 } from "@/lib/team-scope";
import { 计划内容列, 计划版of } from "@/lib/project-core/clash-plan";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

/** 被顶下来的那件。计划 = 另记成的客户跟进计划；没有 = 和这次写的是同一件事，或者只有日子没写事 */
export type 被顶的下一步 = {
  事: string; 时间: Date | null;
  计划?: { id: string; 版: string; 日: string; /** 原来没定日子，计划的日子照哪来的 */ 补日?: "这次" | "当天" };
};

/** 写项目下一步之前、同一个事务里调。没撞上回 null */
export async function 留下被顶的(
  tx: Prisma.TransactionClient, me: { id: string }, projectId: string, 版: unknown, 新: { nextStepText: string; nextStepAt: Date | null }, now: Date,
): Promise<被顶的下一步 | null> {
  if (!能力("project") || typeof 版 !== "string" || !版) return null;
  return 看全部(async () => {
    // 重新读：前面读项目到这里之间可能又变了
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { customerId: true, ownerId: true, nextStepText: true, nextStepAt: true } });
    if (!p || !下一步变了(projectId, 版, p)) return null;
    const 事 = p.nextStepText?.trim() ?? "";
    if (!事 && !p.nextStepAt) return null; // 同事清空了：没有东西可留，也不把更早的写回来
    const 底 = { 事, 时间: p.nextStepAt };
    if (!事 || 事 === 新.nextStepText.trim()) return 底;
    return { ...底, 计划: await 另记计划(tx, me, projectId, p, 底, 新.nextStepAt, now) };
  });
}

/** 这条沟通最近一次写下的下一步，和最近一份「留」（两份可能不在同一条日志上：没顶下东西的那次不写「留」） */
async function 这条写过的(tx: Prisma.TransactionClient, projectId: string, followUpId: string) {
  type 记下 = { 项目id: string; 沟通id?: string; 指纹: string; 钥号?: string; 留?: { 时间: string | null; 计划?: string; 计划版?: string } };
  const 行们 = await tx.auditLog.findMany({ where: { entity: "FollowUp", entityId: followUpId, detail: { contains: '"带出下一步":' } }, orderBy: { at: "desc" }, select: { at: true, detail: true } });
  const 份们 = 行们.flatMap((r) => {
    try {
      const 记 = (JSON.parse(r.detail ?? "null") as { 带出下一步?: 记下 } | null)?.带出下一步;
      return 记?.项目id === projectId && 记.沟通id === followUpId ? [{ at: r.at, 记 }] : [];
    } catch { return []; }
  });
  return { 最近: 份们[0], 留: 份们.find((x) => x.记.留)?.记.留 };
}

/** 项目现在的下一步不是这条最近写下的那份，而且不全是我自己在待办上改的 */
async function 别人动过(tx: Prisma.TransactionClient, me: { id: string }, projectId: string, 最近: { at: Date; 记: { 指纹: string; 钥号?: string } } | undefined, 现: { nextStepText: string | null; nextStepAt: Date | null }) {
  if (!最近 || !下一步变了(projectId, `${最近.记.钥号}.${最近.记.指纹}`, 现)) return false;
  const 谁们 = await tx.auditLog.findMany({ where: { entity: "Project", entityId: projectId, action: "update", at: { gte: 最近.at }, detail: { contains: '"下一步时间":' } }, select: { userId: true } });
  return !谁们.length || 谁们.some((x) => x.userId !== me.id); // 查不到是谁：按别人算，宁可多留一条
}

/** 另记的计划没人动过（没完成、内容没变，见 clash-plan.ts）才删，删成回 true。人动过的归人管 */
async function 收掉计划(tx: Prisma.TransactionClient, me: { id: string; name: string }, 留: { 计划?: string; 计划版?: string }): Promise<boolean> {
  if (!留.计划 || !留.计划版) return false;
  const 现 = await tx.followPlan.findUnique({ where: { id: 留.计划 }, select: { ...计划内容列, updatedAt: true } });
  if (!现 || 现.done || 计划版of(留.计划, 现) !== 留.计划版) return false;
  const 删 = await tx.followPlan.deleteMany({ where: { id: 留.计划, done: false, updatedAt: 现.updatedAt } });
  if (!删.count) return false;
  await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: "delete", entity: "FollowPlan", entityId: 留.计划, summary: "改沟通时下一步又写回了同一件事，另记的跟进计划收掉" } });
  return true;
}

/**
 * 30 分钟内改沟通、写项目下一步之前，同一个事务里调。项目上现在那件要被换掉时：
 * - 后来别人动过（和这条最近写下的对不上）：按项目现在的事项和日子留；
 * - 没人动过、记的时候和同事写的是同一件事（当时没另留）：按同事定的日子留；
 * - 又写回另记成计划的那件：计划没人动过就收掉，只留同事定的日子，之后删这条仍退得回。
 * 不用留回 null
 */
export async function 改前留下同事的(
  tx: Prisma.TransactionClient, me: { id: string; name: string }, projectId: string, followUpId: string, 新: { 文字: string | null; 时间: Date | null }, now: Date,
): Promise<被顶的下一步 | null> {
  if (!能力("project")) return null;
  return 看全部(async () => {
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { customerId: true, ownerId: true, nextStepText: true, nextStepAt: true } });
    if (!p) return null;
    const 事 = p.nextStepText?.trim() ?? "", 新事 = 新.文字?.trim() ?? "";
    if (事 === 新事 && (p.nextStepAt?.getTime() ?? null) === (新.时间?.getTime() ?? null)) return null; // 没变
    const { 最近, 留 } = await 这条写过的(tx, projectId, followUpId);
    const 计划事 = 留?.计划 ? (await tx.followPlan.findUnique({ where: { id: 留.计划 }, select: { subject: true } }))?.subject.trim() : undefined;
    if (事 && (await 别人动过(tx, me, projectId, 最近, p))) {
      const 底 = { 事, 时间: p.nextStepAt };
      if (留 && 计划事 === 事) await 收掉计划(tx, me, 留); // 同一件事有了更新的一份，旧的不另占一条
      return 事 === 新事 ? 底 : { ...底, 计划: await 另记计划(tx, me, projectId, p, 底, 新.时间, now) };
    }
    if (事 === 新事) return null;
    if (留 && 新事 && 计划事 === 新事) return (await 收掉计划(tx, me, 留)) ? { 事: 新事, 时间: 留.时间 ? new Date(留.时间) : null } : null;
    const 原 = 事 ? await 同事那件还在(tx, projectId, followUpId, p.nextStepText) : null;
    if (!原) return null;
    const 底 = { 事, 时间: 原.时间 ? new Date(原.时间) : null };
    return { ...底, 计划: await 另记计划(tx, me, projectId, p, 底, 新.时间, now) };
  });
}

/** 把被顶下来的那件建成客户跟进计划：归项目负责人，负责人停用的归经手的人；没定日子的照这次的日子，都没有排当天。记上是哪个项目的，项目换客户、撤回合并、丢单时才跟得上 */
async function 另记计划(
  tx: Prisma.TransactionClient, me: { id: string }, projectId: string, p: { customerId: string; ownerId: string | null }, 底: { 事: string; 时间: Date | null }, 这次: Date | null, now: Date,
): Promise<NonNullable<被顶的下一步["计划"]>> {
  const 源 = 底.时间 ?? 这次;
  const 墙 = 源 && 时刻转北京墙钟(源);
  // 只写日期的下一步存成 08:30，记回计划时还按纯日期（同 plan-to-project.ts 的 顶下）
  const 排 = parseScheduleDate(!墙 ? calendarDay(now) : 墙.endsWith("08:30") ? 墙.slice(0, 10) : 源.toISOString())!;
  const 负责 = p.ownerId ? await tx.user.findUnique({ where: { id: p.ownerId }, select: { id: true, active: true } }) : null;
  const 计划 = await tx.followPlan.create({
    data: { subject: 底.事, plannedAt: 排.at!, plannedOn: 排.on, plannedHasTime: 排.hasTime, customerId: p.customerId, ownerId: 负责?.active ? 负责.id : me.id, tagProjectId: projectId },
    select: { id: true, ...计划内容列 },
  });
  return { id: 计划.id, 版: 计划版of(计划.id, 计划), 日: 墙 ? 墙.slice(0, 10) : calendarDay(now), ...(底.时间 ? {} : { 补日: 这次 ? "这次" as const : "当天" as const }) };
}

/** 拼进「带出下一步」那一格：删这条沟通时退回被顶的那件要用。不放原文（文字从计划上取） */
export const 留记of = (x: 被顶的下一步 | null | undefined) =>
  x ? { 留: { 时间: x.时间?.toISOString() ?? null, ...(x.计划 ? { 计划: x.计划.id, 计划版: x.计划.版 } : x.事 ? { 同事: true as const } : {}) } } : {};
