/** 撤回合并时哪些行随整组留下的联系人 / 项目留在原处（从 customer-merge.ts 搬出） */
import type { Prisma } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import type { 改指表名 } from "./customer-merge";

type Tx = Prisma.TransactionClient;

export const 分段 = <T,>(xs: readonly T[], n = 400): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

/**
 * 撤回合并「只改一格」时随整组留下的联系人 / 项目留在原处的行（id → 原因）：
 *   - 号码、联系人挂靠：contactId 是留下的联系人
 *   - 沟通：经 FollowUpProject 挂在留下的项目上；没挂项目、contactId 是留下的联系人
 *   - 卡点、客户终止凭证、渠道来访：projectId 是留下的项目
 *   - 跟进计划：培育（projectId）/ 售后回访（afterSaleProjectId）给留下的项目排的，做没做完都算（T-0775）
 */
export async function 随留下的(tx: Tx, t: 改指表名, ids: string[], 留人: ReadonlySet<string>, 留项目: ReadonlySet<string>): Promise<Map<string, string>> {
  const 随 = new Map<string, string>();
  if (!ids.length) return 随;
  const 人们 = [...留人];
  const 项目们 = [...留项目];
  if (t === "followPlan" && 项目们.length)
    for (const r of await 分段查(ids, (段) => tx.followPlan.findMany({ where: { id: { in: 段 } }, select: { id: true, projectId: true, afterSaleProjectId: true, tagProjectId: true } })))
      if ((r.projectId || r.afterSaleProjectId ? [r.projectId, r.afterSaleProjectId] : [r.tagProjectId]).some((p) => p && 留项目.has(p))) 随.set(r.id, "随项目留在原处");
  if (t === "task" && 项目们.length)
    for (const r of await 分段查(ids, (段) => tx.task.findMany({ where: { id: { in: 段 } }, select: { id: true, tagProjectId: true } })))
      if (r.tagProjectId && 留项目.has(r.tagProjectId)) 随.set(r.id, "随项目留在原处");
  if (t === "entRepeatTodo" && 项目们.length)
    for (const r of await 分段查(ids, (段) => tx.entRepeatTodo.findMany({ where: { id: { in: 段 } }, select: { id: true, projectId: true } })))
      if (留项目.has(r.projectId)) 随.set(r.id, "随项目留在原处");
  for (const 段 of 分段(ids)) {
    if ((t === "contactMethod" || t === "contactCustomer") && 人们.length) {
      const 行 = t === "contactMethod"
        ? await tx.contactMethod.findMany({ where: { id: { in: 段 }, contactId: { in: 人们 } }, select: { id: true } })
        : await tx.contactCustomer.findMany({ where: { id: { in: 段 }, contactId: { in: 人们 } }, select: { id: true } });
      for (const r of 行) 随.set(r.id, "随联系人留在原处");
    }
    // 只挂在留下的联系人身上、没挂项目的沟通跟着人留下（挂了项目的跟项目走：项目回 B 就回 B）
    if (t === "followUp" && 人们.length)
      for (const r of await tx.followUp.findMany({ where: { id: { in: 段 }, contactId: { in: 人们 }, projectNode: { is: null } }, select: { id: true } })) 随.set(r.id, "随联系人留在原处");
    if (t === "followUp" && 项目们.length)
      for (const r of await tx.followUpProject.findMany({ where: { followUpId: { in: 段 }, projectId: { in: 项目们 } }, select: { followUpId: true } })) 随.set(r.followUpId, "随项目留在原处");
    if (t === "entBlocker" && 项目们.length)
      for (const r of await tx.entBlocker.findMany({ where: { id: { in: 段 }, projectId: { in: 项目们 } }, select: { id: true } })) 随.set(r.id, "随项目留在原处");
    if (t === "entInvalidProof" && 项目们.length)
      for (const r of await tx.entInvalidProof.findMany({ where: { id: { in: 段 }, projectId: { in: 项目们 } }, select: { id: true } })) 随.set(r.id, "随项目留在原处");
  }
  if (t === "entChannelVisit" && 项目们.length)
    for (const r of await 分段查(ids, (段) => tx.entChannelVisit.findMany({ where: { id: { in: 段 } }, select: { id: true, projectId: true } })))
      if (r.projectId && 留项目.has(r.projectId)) 随.set(r.id, "随项目留在原处");
  return 随;
}
