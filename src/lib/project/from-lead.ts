/**
 * 企业版项目模式下，线索转化顺手建一个项目（10-25 F6）。
 *
 * 原来项目模式里线索只能「转客户」，转完客户上一个项目都没有，跟进流程断在线索这一步。
 * 现在转客户（convertLead）或并到已有客户（mergeLeadInto）时，在同一个事务里给那位客户建一个项目：
 * 名字用线索名（截到项目名上限），负责人跟线索负责人走，联系人挂客户的主要联系人，
 * 放在第一个节点、记一行节点变更，和建档向导建出来的项目一样。金额、币种留默认，到项目里再填。
 * 不是企业版或者没开项目模式时调用方不进这里，和原来一样只转客户。
 *
 * 10-26 验收 #13：转出来的项目没有来源线索、没有下一步时间、没有首条跟进，开了超时回收的一转过去就按节点时长在倒数，
 * 项目页上也看不出是哪条线索来的。现在转化时必须带一条首条跟进（和建档向导同一套规整，lib/project/wizard.ts 规整沟通）：
 * 跟进记在客户和主要联系人上、挂到项目的第一个节点，下一步时间写到项目上，项目记下来源线索 id。
 *
 * 10-28：企业版导入 / 同步进来的线索也走这里建成线索阶段的项目（enterprise-import/apply.ts）。原系统那条线索没有首条沟通，
 * 所以 跟进 可以不给：不建跟进、不动客户最近跟进时间、项目不带下一步时间；
 * 联系人Id 给了就用给的（null = 不挂），不给照旧挂客户的主要联系人。
 */
import { 认首条联系人, 归闸 } from "@/lib/biz-core/follow-contact-gate";
import { 建时记进程 } from "@/lib/project-core/process-note";
import type { Prisma } from "@/generated/prisma";
import { 默认币种 } from "@/lib/currency";
import { 新项目起点 } from "@/lib/biz-core/first-node-db";
import { 项目名上限, type 规整好的沟通 } from "@/lib/project-core/wizard";
import { 新项目默认值 } from "@/lib/project-core/proj-fields";
import { 项目变了 } from "@/lib/biz-core/assign-write";
import { 清历史隐藏标记 } from "@/lib/biz-core/history-hide";
import { 记重复标记 } from "@/lib/biz-core/follow-dup-enroll";

export async function 线索建项目(
  tx: Pick<Prisma.TransactionClient, "contact" | "project" | "projectNodeLog" | "followUp" | "followUpProject" | "entProjectNote" | "customer" | "setting" | "entFollowUpDup" | "entFollowUpInvalid" | "entFollowUpP2Pending" | "entFollowJudgeNote" | "entNoReach" | "attachment">,
  a: {
    线索名: string; leadId: string; customerId: string; ownerId: string; creatorId: string; /** 节点日志首行记录人和首条沟通责任人；不传取 creatorId（导入拆分时 creatorId 是客户创建人，这里仍传负责人 ?? 操作人） */ 记录人Id?: string; 跟进?: 规整好的沟通; 联系人Id?: string | null; /** 首条那句话记成项目进程（人点的）；没有联系人的不传也记进程 */ 记进程?: boolean;
    /** 分配方式（11-18 复盘第 5 类，潜客培育必填清单要看它）：线索转化按谁建给谁（建给谁的分配方式），导入按原表那一行（导入分配方式） */
    分配方式: string | null;
  },
): Promise<string> {
  const 联系人 =
    a.联系人Id !== undefined
      ? a.联系人Id ? { id: a.联系人Id } : null
      : await 认首条联系人(tx as Prisma.TransactionClient, a.customerId).then((id) => (id ? { id } : null));
  const 落 = await 新项目起点(a.分配方式, { db: tx as Prisma.TransactionClient });
  const 项目 = await tx.project.create({
    data: {
      name: a.线索名.trim().slice(0, 项目名上限), customerId: a.customerId, contactId: 联系人?.id ?? null,
      ownerId: a.ownerId, creatorId: a.creatorId, amount: 0, currency: 默认币种,
      phase: 落.phase, node: 落.node, nextStepAt: a.跟进?.nextStepAt ?? null, nextStepText: a.跟进?.nextStepText ?? null, sourceLeadId: a.leadId,
      // 项目来源不写：线索没有渠道，渠道统计回落客户来源
      ...新项目默认值(true, { 分配方式: a.分配方式, 项目来源: null }),
    },
  });
  await tx.projectNodeLog.create({ data: { projectId: 项目.id, userId: a.记录人Id ?? a.creatorId, toPhase: 落.phase, toNode: 落.node } });
  await 项目变了(tx as Prisma.TransactionClient, [a.customerId]); // 1213A-B4：客户分配方式跟项目走
  if (!a.跟进) return 项目.id;
  // 沟通须有联系人（T-0727）：没有对接联系人的记成项目进程，客户最近跟进时间不动
  if (归闸(a.跟进.type) && (a.记进程 || !联系人)) {
    await 建时记进程(tx, { projectId: 项目.id, node: 落.node, ownerId: a.记录人Id ?? a.creatorId, content: a.跟进.content, occurredAt: a.跟进.occurredAt });
    await 清历史隐藏标记(tx, a.customerId);
    return 项目.id;
  }
  const 跟进 = await tx.followUp.create({
    data: {
      type: a.跟进.type, method: a.跟进.method, initiator: a.跟进.initiator, content: a.跟进.content, occurredAt: a.跟进.occurredAt, title: "", status: "已完成",
      customerId: a.customerId, contactId: 联系人?.id ?? null, ownerId: a.记录人Id ?? a.creatorId,
    },
  });
  // 二期（P-沟通-16 ③）：E-564 定 5 个入口都标，重复标记和「未计入」标签都走正常判定
  await 记重复标记(tx, 跟进.id);
  // 建项目带出的首条沟通（M-公海-54：建项目 + 首条沟通合计 1 次，补录早日期也回满额度，tri-state-quota.ts 额度沟通日of）
  await tx.followUpProject.create({ data: { followUpId: 跟进.id, projectId: 项目.id, node: 落.node, withProjectCreate: true } });
  // 并到已有客户时那位可能有更晚的跟进：只往后挪，不往回改
  await tx.customer.updateMany({
    where: { id: a.customerId, OR: [{ lastFollowAt: null }, { lastFollowAt: { lt: a.跟进.occurredAt } }] },
    data: { lastFollowAt: a.跟进.occurredAt },
  });
  await 清历史隐藏标记(tx, a.customerId);
  return 项目.id;
}
