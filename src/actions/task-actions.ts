"use server";
/** 勾待办、勾跟进计划的页面入口（从 customers/[id]/actions.ts 搬出，T-1798） */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { prisma, defaultClient } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { 有规矩 } from "@/lib/house-rules";
import { 看全部 } from "@/lib/team-scope";
import { 本人勾完成挡 } from "@/lib/enterprise/follow-perm";
import { 同事项目计划挡 } from "@/lib/enterprise/plan-project-guard";
import { 计划办结, 计划恢复 } from "@/lib/enterprise/notice-settle";
import { 全称或显名, 显名列 } from "@/lib/biz-core/customer-title";

async function 客户名(id: string): Promise<string> {
  const c = await prisma.customer.findUnique({ where: { id }, select: 显名列 });
  // 日志里叫客户：全称或显名（11-19 口径）
  return c ? 全称或显名(c) : id;
}

function 刷新待办(客户id: string) {
  for (const p of [`/customers/${客户id}`, "/dashboard", "/follow-ups/plans"]) revalidatePath(p);
}

/** 只给「勾完成 / 取消完成」用：自己名下的放行（见 本人勾完成挡）。别的动作走 事项挡。不是企业版 null */
async function 勾完成挡(me: Awaited<ReturnType<typeof requireUser>>, 哪种: "task" | "plan", id: string): Promise<string | null> {
  if (!有规矩("客户")) return null;
  const 原 = 哪种 === "task"
    ? await defaultClient.task.findUnique({ where: { id }, select: { customerId: true, ownerId: true } })
    : await defaultClient.followPlan.findUnique({ where: { id }, select: { customerId: true, ownerId: true } });
  return 本人勾完成挡(me, 原?.customerId, 原?.ownerId);
}

export async function toggleTask(id: string, done: boolean) {
  try {
    const me = await requireUser();
    // 空编号会改到全部待办（updateMany 丢掉 undefined 条件），同 completePlan（T-0979）
    if (typeof id !== "string" || !id) return { ok: false as const, error: "没找到这条待办" };
    const 挡 = await 勾完成挡(me, "task", id);
    if (挡) return { ok: false as const, error: 挡 };
    // 同状态重复提交（慢时点了两下）不重写首次完成时间、不再记操作记录，同 completePlan
    const 变 = await prisma.task.updateMany({ where: { id, done: !done }, data: { done, doneAt: done ? new Date() : null } });
    // 一条没改到：状态本来就是这样，或改不了、不在了——空写一次，后两种照原样报
    const t = 变.count ? await prisma.task.findUniqueOrThrow({ where: { id } }) : await prisma.task.update({ where: { id }, data: {} });
    if (变.count) await recordAudit({
      user: me, action: "update", entity: "Task", entityId: id,
      summary: `待办「${t.title}」标记为${done ? "已完成" : "未完成"}`,
    });
    刷新待办(t.customerId);
    return { ok: true as const };
  } catch (e) {
    return 不在了(e);
  }
}

/** 完成一条计划。`完成 = false` 是撤销（审查 M10）：提示条里那个「撤销」走这里，改回未完成 */
export async function completePlan(id: string, 完成 = true) {
  try {
    const me = await requireUser();
    if (typeof id !== "string" || !id) return { ok: false as const, error: "没找到这条跟进计划" }; // 空编号会改到全部计划（T-0979）
    const 挡 = (await 勾完成挡(me, "plan", id)) ?? (await 同事项目计划挡(me, id));
    if (挡) return { ok: false as const, error: 挡 };
    // 同状态重复提交不重写首次完成时间。撤销时清空，再完成才记录新时刻。
    const 变 = await prisma.followPlan.updateMany({ where: { id, done: !完成 }, data: { done: 完成, doneAt: 完成 ? new Date() : null } });
    const p = await prisma.followPlan.findUniqueOrThrow({ where: { id } });
    if (变.count) await (完成 ? 计划办结([id]) : 计划恢复([id]));
    if (变.count) await recordAudit({
      user: me, action: "update", entity: "FollowPlan", entityId: id,
      summary: 完成
        // 看全部：计划主人可能已经看不到这位客户了（市场分给销售后），审计还要写客户名
        ? `完成跟进计划「${p.subject}」（${await 看全部(() => 客户名(p.customerId))}）`
        : `撤销完成跟进计划「${p.subject}」（${await 看全部(() => 客户名(p.customerId))}）`,
    });
    revalidatePath(`/customers/${p.customerId}`);
    revalidatePath("/follow-ups/plans");
    revalidatePath("/dashboard");
    return { ok: true as const };
  } catch (e) {
    return 不在了(e);
  }
}
