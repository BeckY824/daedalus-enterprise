/**
 * 别线公海上「我写的沟通」（T-0766，E-585 / E-1542）：客户只读页、项目只给名页、翻页和重读共用。
 * 只给看的人自己写的正文（号码打码）和自己传的附件；别人写的只给条数和最近一次时间；联系人、参与人、原始聊天都不带。
 */
import { prisma, defaultClient } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 沟通附件们 } from "@/lib/attachments";
import { followHistoryInclude, followHistoryOrder, serializeFollowHistory } from "@/app/(app)/customers/[id]/follow-history-query";
import type { FollowUpRow } from "@/app/(app)/customers/[id]/types";
import { 附件名公海码 } from "@/lib/biz-core/pool-attach-name";
import { 公海文字打码 } from "@/lib/biz-core/phone-mask";
import type { 附件 } from "@/lib/attachment-rules";
import type { 谁 } from "@/lib/biz-core/permissions";
import { 标已删联系人 } from "./follow-contact-gone";
import { 别线沟通给看, 沟通给看档, 收起话 } from "@/lib/biz-core/pool-line-scope";

export type 我写的一页 = { rows: FollowUpRow[]; hasMore: boolean; 别人: { 条数: number; 最近: string } | null };
const 每页 = 50;

export async function 我写的沟通(me: 谁, 在: { customerId: string } | { projectId: string }, before?: { occurredAt: string; id: string }, 只这条?: string): Promise<我写的一页> {
  const 底 = "customerId" in 在 ? { customerId: 在.customerId } : { projectNode: { is: { projectId: 在.projectId } } };
  const 前 = before ? { 时: new Date(before.occurredAt), id: before.id } : null;
  const [行, 别人数, 别人近] = await 看全部(() => Promise.all([
    prisma.followUp.findMany({
      where: { ...底, ownerId: me.id, AND: [...(只这条 ? [{ id: 只这条 }] : []), ...(前 ? [{ OR: [{ occurredAt: { lt: 前.时 } }, { occurredAt: 前.时, id: { lt: 前.id } }] }] : [])] },
      orderBy: followHistoryOrder, take: 每页 + 1, include: followHistoryInclude,
    }),
    prisma.followUp.count({ where: { ...底, ownerId: { not: me.id } } }),
    prisma.followUp.findFirst({ where: { ...底, ownerId: { not: me.id } }, orderBy: followHistoryOrder, select: { occurredAt: true } }),
  ]));
  const 页 = 行.slice(0, 每页);
  const 档 = await 沟通给看档(me, 页);
  const 给 = 页.filter((f) => 档.get(f.id)?.档 === "本人正文");
  const 附 = await 本人传的附件(me, 给.map((f) => f.id));
  return {
    rows: 给.map((f) => ({ ...去联系人(serializeFollowHistory(f, true)), ...(附.get(f.id)?.length ? { 附件: 附.get(f.id) } : {}) })),
    hasMore: 行.length > 每页,
    别人: 别人近 ? { 条数: 别人数, 最近: 别人近.occurredAt.toISOString() } : null,
  };
}

const 去联系人 = (r: FollowUpRow): FollowUpRow => ({ ...r, participants: null, sourceText: null, contactName: null, contactPosition: null, contactId: null, opportunityId: null, opportunity: null });

/** 这几条上我自己传的附件（E-585），文件名打公海码 */
export async function 本人传的附件(me: 谁, ids: string[]): Promise<Map<string, 附件[]>> {
  const 全 = ids.length ? await 沟通附件们(defaultClient, ids) : new Map<string, 附件[]>();
  return new Map([...全].map(([id, 们]) => [id, 附件名公海码(们.filter((a) => a.传的人 === me.id), true)]));
}

/**
 * 客户自己照常看得到时（客户页汇总、翻页、重读），按档收那几条：本人回避期内的收起（T-0804）；项目在别线公海的，别人写的收起，本人写的打码、附件只留自己传的；别的行原样。
 * 记在哪 = 沟通不是记在这位客户名下的（关联项目带进来的），按它自己的客户判；没收回 同 沟通给看档
 */
export async function 汇总按档收(me: 谁 | undefined, rows: FollowUpRow[], customerId: string, 记在哪?: ReadonlyMap<string, string>, 没收回 = false): Promise<FollowUpRow[]> {
  const 行们 = rows.map((r) => ({ id: r.id, ownerId: r.ownerId ?? null, customerId: 记在哪?.get(r.id) ?? customerId }));
  const 档 = me ? await 别线沟通给看(me, 行们, undefined, { 没收回 }) : null;
  if (!档?.size) return 标已删联系人(rows); // 绝大多数客户到这里为止
  return (await 标已删联系人(rows)).map((r) => {
    const g = 档.get(r.id);
    if (!me || !g) return r;
    const 话 = 收起话(g);
    if (话) return { ...去联系人(r), title: "", content: 话, 附件: undefined, 本人可改到: undefined };
    return { ...r, title: 公海文字打码(r.title, true), content: 公海文字打码(r.content, true), participants: 公海文字打码(r.participants, true), sourceText: 公海文字打码(r.sourceText, true), ...(r.附件 ? { 附件: 附件名公海码(r.附件.filter((a) => a.传的人 === me.id).map(({ 可删: _, 删截止: __, ...a }) => a), true) } : {}) }; // 项目在别线公海，删附件接口不放，不给删除钮
  });
}
