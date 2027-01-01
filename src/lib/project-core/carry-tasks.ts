/** 从 lib/project/carry-tasks 拆出来、企业版也要用的那几个：只靠底层，说明见原文件 */
import type { Prisma } from "@/generated/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 公海规则, 进公海关待办尾 } from "@/lib/project-core/pool-rules";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";

/** 转让搬走的待办、计划（撤销自动分配的还原单用）：id + 搬之前各自的 carriedFrom（原标，没有 = null），撤销时原样还回去 */
export export type 搬走的 = { 待办: string[]; 计划: string[]; 原标: Record<string, string | null> };

/** 界面上出不出「待办一起转」这个勾 */
export export function 换人带待办开着(): boolean {
  return 有规矩("移交") && 公海规则.换负责人带待办;
}

/**
 * 待办痕 那句的开头（超时未跟进自动转 reply-overdue.ts 靠它认出手动转让那行，改字要一起改那边的用例）。
 * 待办痕 只在碰了待办时才有：「换负责人带待办」开关（换人带待办开着）关掉、或没传带待办（只对分配线索、公海领取 / 分配成立，项目转让一律搬），改项目 的手动转让原因就会变空，
 * 超时未跟进自动转就不起算了——所以 改项目 那时改记 手动转让痕（下面），不靠这一句
 */
export export const 待办痕头 = "原负责人没做完的待办";

export const 带回待办动作 = "pool-todo-reopen";

/** 撤销领取 / 分配项目（pool-undo.ts 撤回项目公海）：这次出公海带回的那批关回去、还给原负责人；只动还在 现 名下、没做完的 */
export async function 再关项目待办(tx: Prisma.TransactionClient, projectId: string, 现: string, 放: { at: Date; fromOwnerId: string | null }): Promise<void> {
  if (!放.fromOwnerId) return;
  await 看全部(async () => {
    const 行 = await tx.auditLog.findFirst({ where: { entity: "Project", entityId: projectId, action: 带回待办动作, at: { gte: 放.at } }, orderBy: { at: "desc" }, select: { detail: true } });
    if (!行?.detail) return;
    const [待办, 计划] = JSON.parse(行.detail) as string[][];
    const 改 = { done: true, doneAt: 放.at, ownerId: 放.fromOwnerId!, carriedFrom: null };
    for (const t of await 分段查(待办, (段) => tx.task.findMany({ where: { id: { in: 段 }, ownerId: 现, done: false }, select: { id: true, title: true } }))) {
      await tx.task.update({ where: { id: t.id }, data: { ...改, title: `${t.title}${进公海关待办尾}` } });
    }
    for (const x of await 分段查(计划, (段) => tx.followPlan.findMany({ where: { id: { in: 段 }, ownerId: 现, done: false }, select: { id: true, subject: true } }))) {
      await tx.followPlan.update({ where: { id: x.id }, data: { ...改, subject: `${x.subject}${进公海关待办尾}` } });
    }
  });
}

/** 领客户时重新打开的客户层那一批（撤销领取按它关回去）。留原 = 其中仍归原负责人的（挂在已结束的别线项目上的） */
export export type 重开的 = { 待办: string[]; 计划: string[]; 留原?: { 待办: string[]; 计划: string[] } };
