import type { Prisma } from "@/generated/prisma";
import { scheduleValue } from "@/lib/schedule-date";
import type { FollowUpRow } from "@/lib/biz-core/follow-row-type";
import { 公海文字打码 } from "@/lib/biz-core/phone-mask";

export const followHistoryInclude = {
  owner: { select: { name: true } },
  contact: { select: { name: true, position: true } },
  source: { select: { text: true } },
  opportunity: { select: { id: true, name: true, customerId: true } },
} satisfies Prisma.FollowUpInclude;
export const followHistoryOrder = [{ occurredAt: "desc" }, { id: "desc" }] satisfies Prisma.FollowUpOrderByWithRelationInput[];

/** 在公海 = 这条记在公海客户名下：标题、内容、转写里写的号码打公海码（E-628 三 审查必改 1），领回才看全 */
export function serializeFollowHistory(f: Prisma.FollowUpGetPayload<{ include: typeof followHistoryInclude }>, 在公海 = false): FollowUpRow {
  return {
    id: f.id, type: f.type, method: f.method, initiator: f.initiator, title: 公海文字打码(f.title, 在公海), content: 公海文字打码(f.content, 在公海), status: f.status, duration: f.duration,
    occurredAt: f.occurredAt.toISOString(), dueAt: scheduleValue(f.dueAt, f.dueOn), dueHasTime: f.dueHasTime,
    participants: 公海文字打码(f.participants, 在公海), sourceText: 公海文字打码(f.source?.text ?? null, 在公海), ownerId: f.ownerId, ownerName: f.owner.name,
    contactName: f.contact?.name ?? null, contactPosition: f.contact?.position ?? null, contactId: f.contactId,
    opportunityId: f.opportunityId,
    opportunity: f.opportunity?.customerId === f.customerId ? { id: f.opportunity.id, name: f.opportunity.name } : null,
    updatedAt: f.updatedAt.toISOString(),
    createdAt: f.createdAt.toISOString(),
    // 售后回访（11-25，E-283）：列表方式后面带「售后回访」小标；普通的不带这一格
    ...(f.afterSale ? { afterSale: true } : {}),
  };
}
