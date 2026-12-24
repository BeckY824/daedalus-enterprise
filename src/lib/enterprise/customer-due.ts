import { prisma } from "@/lib/prisma";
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
