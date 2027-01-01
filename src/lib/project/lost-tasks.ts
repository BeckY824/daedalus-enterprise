/**
 * 项目丢单（含线索流失）时，负责人在这个项目上没做完的待办和跟进计划关掉；改回在推带回来（企业版，T-1436）。
 * 照退公海「一、关」推出来的做法：认法同 进公海关待办 的「只关点名」那一支。两个函数都只在 改项目节点 的事务里调，调用方先判企业版。
 */
import type { Prisma } from "@/generated/prisma";
import { 丢单关待办尾 } from "@/lib/project-core/pool-rules";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 不跟着转的提醒 } from "@/lib/biz-core/self-reminders";
import { 标接手带来 } from "@/lib/biz-core/carry-tasks";

const 丢单关活动作 = "lost-todo-close";

/** 关掉的标题接 丢单关待办尾，关了几条记一行操作日志（detail = [待办 id, 计划 id]），带回按它认 */
export async function 丢单关活(tx: Prisma.TransactionClient, projectId: string, 操作人: string, at: Date): Promise<void> {
  await 看全部(async () => {
    const p = await tx.project.findUnique({ where: { id: projectId }, select: { customerId: true, name: true, ownerId: true } });
    if (!p?.ownerId) return;
    const 点名 = `「${p.name}」`;
    const 范围 = { customerId: p.customerId, ownerId: p.ownerId, done: false };
    const 接尾 = (s: string) => (s.endsWith(丢单关待办尾) ? s : `${s}${丢单关待办尾}`);
    const 待办: string[] = [], 计划: string[] = [];
    for (const t of await tx.task.findMany({ where: { ...范围, OR: [{ title: { contains: 点名 } }, { tagProjectId: projectId }], AND: 不跟着转的提醒("pool-release") }, select: { id: true, title: true } })) {
      const r = await tx.task.updateMany({ where: { id: t.id, done: false }, data: { done: true, doneAt: at, title: 接尾(t.title) } });
      if (r.count) 待办.push(t.id);
    }
    // 系统自动建的计划不归这里（撤培育计划 管）。选了这个项目的也关（T-1360）；系统给别的项目排的、人又选了这个项目：跟排它的那个走，同 project-attached.ts
    for (const x of await tx.followPlan.findMany({ where: { ...范围, autoBy: null, OR: [{ subject: { contains: 点名 } }, { projectId }, { afterSaleProjectId: projectId }, { tagProjectId: projectId, projectId: null, afterSaleProjectId: null }] }, select: { id: true, subject: true } })) {
      const r = await tx.followPlan.updateMany({ where: { id: x.id, done: false }, data: { done: true, doneAt: at, subject: 接尾(x.subject) } });
      if (r.count) 计划.push(x.id);
    }
    const 几条 = 待办.length + 计划.length;
    if (!几条) return;
    const 名 = (await tx.user.findUnique({ where: { id: 操作人 }, select: { name: true } }))?.name ?? "系统";
    await tx.auditLog.create({ data: { userId: 操作人, userName: 名, at, action: 丢单关活动作, entity: "Project", entityId: projectId, summary: `项目丢单，自动关闭 ${几条} 条待办和跟进计划`, detail: JSON.stringify([待办, 计划]) } });
  });
}

/** 带回最近一次丢单关掉的那一批：到期日、内容不动，给项目现在的负责人；负责人空着或停用就保持关着。丢单后人重开又勾完的（完成时间不是丢单那一刻）不带回 */
export async function 丢单带回活(tx: Prisma.TransactionClient, projectId: string): Promise<void> {
  await 看全部(async () => {
    const 行 = await tx.auditLog.findFirst({ where: { entity: "Project", entityId: projectId, action: 丢单关活动作 }, orderBy: [{ at: "desc" }, { id: "desc" }], select: { at: true, detail: true } });
    if (!行?.detail) return;
    const 现 = (await tx.project.findUnique({ where: { id: projectId }, select: { ownerId: true } }))?.ownerId;
    if (!现 || !(await tx.user.findFirst({ where: { id: 现, active: true }, select: { id: true } }))) return;
    const [待办, 计划] = JSON.parse(行.detail) as [string[], string[]];
    const 改 = { done: false, doneAt: null, ownerId: 现 };
    const 去尾 = (s: string) => s.slice(0, -丢单关待办尾.length);
    for (const t of await 分段查(待办, (段) => tx.task.findMany({ where: { id: { in: 段 }, done: true, doneAt: 行.at, title: { endsWith: 丢单关待办尾 } }, select: { id: true, title: true, ownerId: true } }))) {
      await tx.task.update({ where: { id: t.id }, data: { ...改, title: 去尾(t.title) } });
      if (t.ownerId !== 现) await 标接手带来(tx, { 待办: [t.id] }, t.ownerId);
    }
    for (const x of await 分段查(计划, (段) => tx.followPlan.findMany({ where: { id: { in: 段 }, done: true, doneAt: 行.at, subject: { endsWith: 丢单关待办尾 } }, select: { id: true, subject: true, ownerId: true } }))) {
      await tx.followPlan.update({ where: { id: x.id }, data: { ...改, subject: 去尾(x.subject) } });
      if (x.ownerId !== 现) await 标接手带来(tx, { 计划: [x.id] }, x.ownerId);
    }
  });
}
