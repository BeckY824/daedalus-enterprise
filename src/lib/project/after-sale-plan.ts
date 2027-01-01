import dayjs from "dayjs";
import { 带卡记号 } from "@/lib/enterprise/ai-card-once";
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { recordAudit } from "@/lib/audit";
import { parseScheduleDate } from "@/lib/schedule-date";
import { 全称或显名, 显名列 } from "@/lib/biz-core/customer-title";
import type { SessionUser } from "@/lib/auth";
import { 客户事项挡 } from "@/lib/enterprise/follow-perm";
import { 核售后回访 } from "@/lib/biz-core/follow-needs-project";
import { 售后回访主题 } from "@/lib/project-core/follow-needs-project-text";

/**
 * 沟通记成售后回访后，飞书卡点「记下这条待办」（T-1381 二）：每条都是客户跟进计划，主题「售后回访 · 项目名 · 原话」，
 * 记下给哪个交付结清项目排的——和记沟通框里顺手排下次回访（saveFollowUp 的 附带.plan）同一个写法、同一道权限，一次写成。
 * 绝不去写在推项目的下一步。项目 id 不可信：是不是这位客户的、能不能记在这里核。
 */
export async function 记回访计划(me: SessionUser, p: { customerId: string; subject: string; plannedAt: string; method: string }, 项目id: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const 项 = await 看全部(() => prisma.project.findFirst({
    where: { id: 项目id, customerId: p.customerId },
    select: { name: true, customerId: true, ownerId: true, result: true, customer: { select: 显名列 }, members: { where: { userId: me.id }, select: { inviteStatus: true } } },
  }));
  if (!项) return { ok: false, error: "那个项目已经不在了，请到客户页记跟进计划" };
  // 项目组员只能记回访，不能排计划（P-沟通-04）：过了售后回访那道，还要过建计划的 客户事项挡
  const 错 = (await 核售后回访(me, 项, true)) ?? (await 客户事项挡(me, p.customerId));
  if (错) return { ok: false, error: 错 };
  const 时间 = parseScheduleDate(p.plannedAt);
  if (!时间?.at) return { ok: false, error: "计划时间格式不正确" };
  const 头 = 售后回访主题(项.name), 事 = p.subject.trim();
  if (!事) return { ok: false, error: "请填写跟进主题" };
  const 定于 = 时间.at;
  const 行 = await 带卡记号(me.id, (db) => db.followPlan.create({ data: { subject: 事.startsWith(头) ? 事 : `${头} · ${事}`, plannedAt: 定于, plannedOn: 时间.on, plannedHasTime: 时间.hasTime, method: p.method, customerId: p.customerId, ownerId: me.id, afterSaleProjectId: 项目id } }), (r) => ({ 记录: r.id, 客户: p.customerId, 项目: 项目id, 种类: "计划" }));
  await recordAudit({ user: me, action: "create", entity: "FollowPlan", entityId: 行.id, summary: `给${全称或显名(项.customer)}排了跟进计划（${dayjs(行.plannedAt).format("YYYY-MM-DD")} ${行.method}·${行.subject}）` });
  return { ok: true };
}
