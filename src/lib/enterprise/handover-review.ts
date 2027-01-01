/**
 * 负责人本人转让先过审核（T-1752）：谁能审这一笔。
 * 记下的审核人还在职、能改数据就只认他；没记（没有直属上级、发起人自己是总管理）、他停用了或只能看，由总管理审；
 * 发起人以外没有总管理的给系统管理员账号。谁都不能审自己发起的。
 */
import { prisma } from "@/lib/prisma";
import { 分片 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 待审核, 读ids } from "@/lib/biz-core/handover-db";
import { 移交几个, 移交物, 移交落点 } from "@/lib/biz-core/handover-object"; import { 交接客户名 } from "./handover-names"; import { 待我审核链接 } from "./handover-link";
import { notify } from "./notify";
import { 读组织于 } from "@/lib/biz-core/org";
import { 直属上级of, type 组织 } from "@/lib/project-core/org-core";
import { 条线的线, 条线范围of } from "@/lib/biz-core/line-viewer";
import { 只读角色, 是系统管理员 } from "@/lib/biz-core/permissions";

/** 在职、能改数据的才能审；只能看的人不审，换总管理审 */
const 能当审核人 = (org: 组织, u: string): boolean => org.成员.has(u) && !只读角色({ id: u }, org);

/** 记下的审核人 → 发起人那条线的总管理 → 系统管理员；都没有 = 空（再由 审核人们 查系统管理员账号） */
export function 组织里的审核人(org: 组织, h: { fromUserId: string; reviewerId: string | null }): string[] {
  const 能审 = (u: string) => u !== h.fromUserId && 能当审核人(org, u);
  if (h.reviewerId && 能审(h.reviewerId)) return [h.reviewerId];
  const 们 = [...org.成员.keys()].filter(能审);
  // 用 转让人们（同 能发起跨线）：虚线下属只给看，别条线的总管理不因此审他的
  const 本线 = 们.filter((u) => 条线范围of(org, u)?.转让人们.includes(h.fromUserId));
  if (本线.length) return 本线;
  return 们.filter((u) => 是系统管理员({ id: u }, org));
}

export async function 审核人们(org: 组织, h: { fromUserId: string; reviewerId: string | null }): Promise<string[]> {
  const 有 = 组织里的审核人(org, h);
  if (有.length) return 有;
  return (await prisma.user.findMany({ where: { role: "ADMIN", active: true, id: { not: h.fromUserId } }, select: { id: true } })).map((u) => u.id);
}

/** 自己转自己的客户不另审：系统管理员、条线总管理（E-1747） */
export const 自己转不另审 = (org: 组织, u: string): boolean => 是系统管理员({ id: u }, org) || !!条线的线(org, u);

/** 发起、换接手人时记下的审核人：直属上级；发起人自己是总管理的不记（由别的总管理审） */
export const 发起时审核人 = (org: 组织, 发起人: string): string | null => (是系统管理员({ id: 发起人 }, org) ? null : 直属上级of(org, 发起人) ?? null);

/** 待审核的单发起后（换了接手人也是）：只告诉审核人，接手人这时还不知道。事务提交后调，没发成只记日志 */
export async function 审核通知(me: { id: string; name: string }, handoverId: string): Promise<void> {
  try {
    const h = await 看全部(() => prisma.entHandover.findUnique({ where: { id: handoverId } }));
    if (!h || h.status !== 待审核) return;
    const 接 = (await prisma.user.findUnique({ where: { id: h.toUserId }, select: { name: true } }))?.name ?? "";
    const ids = 读ids(h.customerIds);
    const 谁 = await 审核人们(await 读组织于(prisma), h), title = `${me.name} 申请把 ${移交几个(h)}移交给 ${接}，等你审核${await 交接客户名(ids)}`;
    // 换过接手人的：同一条改成新接手人、重新标未读（唯一键挡着不会再记一条）
    for (const 段 of 分片(谁)) await prisma.entNotice.updateMany({ where: { dedupeKey: `handover:${h.id}:审核`, userId: { in: 段 } }, data: { title, readAt: null } });
    await notify(谁, {
      kind: "交接", title,
      body: `审核通过后对方才能确认接手；驳回后${移交物(h)}仍在原负责人名下。`, link: 待我审核链接, key: `handover:${h.id}:审核`,
    });
  } catch (e) {
    console.warn("[通知] 审核通知没发成：", e);
  }
}

/** 待审核阶段撤回的：接手人还不知道这笔，只收掉审核人那条；别人撤的告诉发起人 */
export async function 撤回待审通知(me: { id: string; name: string }, h: { id: string; kind: string; fromUserId: string; byUserId: string; customerIds: string; projectIds: string }): Promise<void> {
  await prisma.entNotice.updateMany({ where: { dedupeKey: `handover:${h.id}:审核`, readAt: null }, data: { readAt: new Date() } });
  if (me.id !== h.byUserId) await notify([h.byUserId], { kind: "交接", title: `${me.name} 撤回了你发起的移交申请`, body: `${移交物(h)}仍在原负责人名下。`, link: 移交落点(h, h.byUserId), key: `handover:${h.id}:已撤回` });
}
