/** 顶下同事刚改的下一步以后，回执那一句（T-1472）。事务提交以后调；原文按看的人打码、遮金额 */
import { 下一步给看 } from "@/lib/agent/plan-reschedule";
import { 下一步指纹 } from "@/lib/enterprise/follow-next-step";
import { 别线公海只读 } from "@/lib/enterprise/pool-line-view";
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import type { 被顶的下一步 } from "./next-step-clash";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";

/** 谁改的：沟通带出来的认指纹，直接改日子的认日志里的新时间。日志普通员工只读得到自己的，沟通和日志都放开查、只拿来认人；能记沟通的人在项目页上看得到这个项目的沟通是谁记的，只有客户在别线公海时不给看，那时和查不到一样写「同事」 */
async function 谁改的(me: { id: string; role: string }, customerId: string, projectId: string, x: 被顶的下一步): Promise<string> {
  const 沟通们 = await 看全部(() => prisma.followUp.findMany({ where: { projectNode: { projectId } }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true } }));
  const 时 = x.时间?.toISOString();
  const 取 = { orderBy: { at: "desc" }, take: 1, select: { at: true, userId: true, userName: true, entity: true } } as const;
  const 指 = 下一步指纹(projectId, { nextStepText: x.事, nextStepAt: x.时间 });
  const 行们 = await 分段查(沟通们.map((f) => f.id), (段) => 看全部(() => prisma.auditLog.findMany({ where: { entity: "FollowUp", entityId: { in: 段 }, detail: { contains: 指 } }, ...取 })));
  if (时) 行们.push(...(await 看全部(() => prisma.auditLog.findMany({ where: { entity: "Project", entityId: projectId, action: "update", AND: [{ detail: { contains: '"下一步时间":' } }, { detail: { contains: `"新":"${时}"` } }] }, ...取 }))));
  const 行 = 行们.sort((a, b) => b.at.getTime() - a.at.getTime())[0];
  if (行?.userId === me.id) return "你";
  if (行?.entity === "FollowUp" && (await 别线公海只读(me, customerId))) return "同事";
  return 行?.userName || "同事";
}

export async function 撞上话(me: { id: string; name: string; role: string }, customerId: string, projectId: string, x: 被顶的下一步 | null | undefined): Promise<string | undefined> {
  if (!x || (x.事 && !x.计划)) return undefined; // 同一件事：没有另记，不用说
  const 谁 = await 谁改的(me, customerId, projectId, x);
  if (!x.计划) return `项目下一步刚被 ${谁} 改过，没写事项，原来的日子是 ${时刻转北京墙钟(x.时间!)!.slice(0, 10)}`;
  const { 日, 补日 } = x.计划;
  const 尾 = !补日 ? "" : 补日 === "这次" ? `（原来没定日子，先按这次的日子排在 ${日}）` : `（原来没定日子，先排在当天 ${日}）`;
  return `项目下一步刚被 ${谁} 改成「${await 下一步给看(me, customerId, projectId, x.事)}」，已另记成跟进计划${尾}`;
}
