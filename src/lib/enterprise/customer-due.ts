import { cache } from "react";
import { prisma, defaultClient } from "@/lib/prisma";
import { businessValueOf } from "@/lib/business-clock";
import { 虚线只读的 } from "@/lib/team-scope";
import { 可记沟通项目们 } from "@/lib/biz-core/follow-needs-project";
import { 客户id集合 } from "@/lib/biz-core/search-keyword";
import { 权限组织 } from "@/lib/biz-core/org";
import { 只读角色 } from "@/lib/biz-core/permissions";
import { dayjs } from "@/lib/utils";
import { 分组 } from "@/lib/plans-groups";
import { calendarDay, scheduleValue } from "@/lib/schedule-date";
import { 进行中有下一步 } from "@/lib/project-core/next-step-time";

/** 三处到期来源一次取齐（跟进计划、待办、项目下一步），请求内只查一遍：范围条件、默认排序、名单行上那句「原定」、接力抬头都从这一份出 */
const 读到期 = cache(async (me: string) => {
  const 本人 = { done: false, ownerId: me };
  return Promise.all([
    prisma.followPlan.findMany({ where: 本人, select: { customerId: true, plannedAt: true, plannedOn: true, subject: true } }),
    prisma.task.findMany({ where: 本人, select: { customerId: true, dueAt: true, dueOn: true, title: true } }),
    prisma.project.findMany({ where: { ...进行中有下一步, ownerId: me, customer: { pool: null } }, select: { customerId: true, nextStepAt: true, nextStepText: true } }),
  ]);
});

/** 一位一行：日 = 最久那条的到期日，下一步 = 那条写的话（项目下一步没写话就是空串），另有 = 这位还有几条也到期了 */
export type 待跟 = { customerId: string; 日: string; 下一步: string; 另有: number };

/**
 * 「我待跟的」（客户页范围，Even E-1615 / E-1618）：轮到本人跟、今天到期或已过期没跟的客户，一位只算一次，到期最久的排最前。
 * 和右上角跟进名单「只看我的」同一份判断：本人的未完成计划、待办，加本人负责、进行中、客户不在公海的项目下一步，过同一个 分组()，取逾期和今天。
 * 不套名单里项目段的每段上限（那是摆几行，不是算几位）。查询走限定层，看不到的项目照旧出不来
 */
export async function 待跟们(me: string, 此刻: Date = new Date()): Promise<待跟[]> {
  const [计划, 待办, 项目] = await 读到期(me);
  const 组 = 分组([
    ...计划.map((p) => ({ customerId: p.customerId, 时间: scheduleValue(p.plannedAt, p.plannedOn), 话: p.subject })),
    ...待办.map((t) => ({ customerId: t.customerId, 时间: scheduleValue(t.dueAt, t.dueOn), 话: t.title })),
    ...项目.map((p) => ({ customerId: p.customerId, 时间: calendarDay(p.nextStepAt!), 话: p.nextStepText ?? "" })),
  ], dayjs(此刻));
  // 两组各自按时间排好了；合起来再按时刻排一次，同一位第一次出现的就是最久的那条
  const 到期 = [...组.逾期, ...组.今天].sort((a, b) => businessValueOf(a.时间!) - businessValueOf(b.时间!) || (a.customerId < b.customerId ? -1 : a.customerId > b.customerId ? 1 : 0));
  const 出 = new Map<string, 待跟>();
  for (const x of 到期) {
    if (!x.customerId) continue;
    const 有 = 出.get(x.customerId);
    if (有) 有.另有 += 1;
    else 出.set(x.customerId, { customerId: x.customerId, 日: 日of(x.时间!), 下一步: x.话.trim(), 另有: 0 });
  }
  return [...出.values()];
}

const 日of = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : calendarDay(new Date(businessValueOf(v))));

export async function 待跟客户ids(me: string, 此刻: Date = new Date()): Promise<string[]> {
  return (await 待跟们(me, 此刻)).map((x) => x.customerId);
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
