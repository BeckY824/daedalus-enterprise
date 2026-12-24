import { prisma, defaultClient } from "@/lib/prisma";
import { 虚线只读的 } from "@/lib/team-scope";
import { 可记沟通项目们 } from "@/lib/project/follow-needs-project";
import { 客户id集合 } from "@/lib/search-keyword";
import { 权限组织 } from "./org";
import { 只读角色 } from "./permissions";
import { dayjs } from "@/lib/utils";
import { 分组 } from "@/lib/plans-groups";
import { calendarDay, scheduleValue } from "@/lib/schedule-date";
import { 进行中有下一步 } from "@/lib/project/next-step-time";

/**
 * 「我待跟的」（客户页范围，Even E-1615 / E-1618）：轮到本人跟、今天到期或已过期没跟的客户，一位只算一次。
 * 和右上角跟进名单「只看我的」同一份判断：本人的未完成计划、待办，加本人负责、进行中、客户不在公海的项目下一步，过同一个 分组()，取逾期和今天。
 * 不套名单里项目段的每段上限（那是摆几行，不是算几位）。查询走限定层，看不到的项目照旧出不来
 */
export async function 待跟客户ids(me: string, 此刻: Date = new Date()): Promise<string[]> {
  const 本人 = { done: false, ownerId: me };
  const [计划, 待办, 项目] = await Promise.all([
    prisma.followPlan.findMany({ where: 本人, select: { customerId: true, plannedAt: true, plannedOn: true } }),
    prisma.task.findMany({ where: 本人, select: { customerId: true, dueAt: true, dueOn: true } }),
    prisma.project.findMany({ where: { ...进行中有下一步, ownerId: me, customer: { pool: null } }, select: { customerId: true, nextStepAt: true } }),
  ]);
  const 组 = 分组([
    ...计划.map((p) => ({ customerId: p.customerId, 时间: scheduleValue(p.plannedAt, p.plannedOn) })),
    ...待办.map((t) => ({ customerId: t.customerId, 时间: scheduleValue(t.dueAt, t.dueOn) })),
    ...项目.map((p) => ({ customerId: p.customerId, 时间: calendarDay(p.nextStepAt!) })),
  ], dayjs(此刻));
  return [...new Set([...组.逾期, ...组.今天].flatMap((x) => (x.customerId ? [x.customerId] : [])))];
}

/**
 * 接力只接记得了沟通的（T-1073）：只读角色一位不接；虚线下属等整页只读的、公海里的，名下有我能记的项目（含售后回访）才接，
 * 判断就是 只读客户 / 可记沟通项目们（客户页记沟通框同一套）。别的客户没项目也接，弹框里能建。只管接力的次序，「我待跟的」名单不收
 */
export async function 记得了沟通的(me: { id: string; role: string }, ids: string[]): Promise<string[]> {
  if (只读角色(me, await 权限组织())) return [];
  const [只读的, 公海] = await Promise.all([
    虚线只读的(defaultClient, ids),
    prisma.customer.findMany({ where: { AND: [客户id集合(ids), { pool: { isNot: null } }] }, select: { id: true } }),
  ]);
  const 记不了 = new Set<string>();
  for (const id of new Set([...只读的, ...公海.map((c) => c.id)])) {
    const x = await 可记沟通项目们(me, id);
    if (!x.可记.length && !x.售后.length) 记不了.add(id);
  }
  return ids.filter((id) => !记不了.has(id));
}
