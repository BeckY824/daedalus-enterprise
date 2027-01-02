/**
 * 单独转自己负责的项目（T-1777，E-1747）：先过直属上级审核，接手人确认才换负责人。和客户转让同一张 EntHandover、同一套状态和通知，
 * customerIds 空、projectIds 放项目。能不能转、转给谁行不行全由 改项目（lib/project/db.ts）在事务里核，这里只管挂单。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 查完再写 } from "@/lib/check-then-write";
import { 有规矩 } from "@/lib/house-rules";
import { 改项目 } from "@/lib/flows/edit-project";
import { 整批或不做, 整批超上限 } from "@/lib/project-core/db";
import type { 线确认 } from "@/lib/biz-core/cross-line-confirm";
import { 在路上条件, 待审核, 读ids } from "@/lib/biz-core/handover-db";
import { 发起时审核人, 审核通知, 自己转不另审 } from "@/lib/enterprise/handover-review";
import { 是项目单 } from "@/lib/biz-core/handover-object";
import { 原负责人在市场手里 } from "@/lib/enterprise/market-transfer";
import { 交接通知 } from "@/lib/enterprise/notice-sources";
import { 是系统管理员of, type 组织 } from "@/lib/project-core/org-core";
import { 权限组织 } from "@/lib/biz-core/org";
import { 名下挂着移交, 客户移交中项目话, 接手人刚停用话 } from "@/lib/enterprise/transfer-recheck";

export const 先过审核话 = "换负责人要先过审核，请单独发起项目转让";
export const 只能移交自己的话 = "只能移交自己负责的项目";
export const 项目在移交中话 = "这个项目已经在移交中";
const 刚动过话 = "有项目刚换了负责人或进了公海，这次没发起，请刷新后重来";

/** 本人转自己的项目要走移交：同客户转让（转自己客户要申请），系统管理员转自己的、市场成员名下的照旧当场 */
export const 本人要移交 = (org: 组织 | null, 我: string, p: { ownerId: string; pooledAt: Date | null }): boolean =>
  !!org && 有规矩("移交") && !p.pooledAt && p.ownerId === 我 && !是系统管理员of(org, 我) && !原负责人在市场手里(org, 我);

/** 这几个里，本人已经单独发起移交、还没了结的 */
async function 已在移交(db: Pick<Prisma.TransactionClient, "entHandover">, 我: string, ids: readonly string[]): Promise<Set<string>> {
  const 要 = new Set(ids);
  const 行 = await db.entHandover.findMany({ where: { kind: "转让", status: 在路上条件, fromUserId: 我, customerIds: "[]" }, select: { kind: true, customerIds: true, projectIds: true } });
  return new Set(行.filter(是项目单).flatMap((h) => 读ids(h.projectIds)).filter((id) => 要.has(id)));
}

export type 移交结果 = { ok: true; 移交: "待审核" | "待确认"; 项目: number } | { ok: false; error: string };

/** 改项目 都核过之后挂一张单。整批或不做：事务里再核一遍，有一个对不上就都不挂 */
export async function 挂项目单(me: { id: string; name: string }, ids: readonly string[], to: string, 线: readonly 线确认[], 理由: string | null): Promise<移交结果> {
  const org = await 权限组织();
  if (!org || !ids.length) return { ok: false, error: 只能移交自己的话 };
  const 待审 = !自己转不另审(org, me.id);
  const 写 = await 整批或不做(() => 看全部(() => 查完再写(async (tx) => {
    const 现 = await 分段查(ids, (段) => tx.project.findMany({ where: { id: { in: 段 }, deletedAt: null }, select: { id: true, ownerId: true, pooledAt: true, customerId: true } }));
    if (现.length !== ids.length || 现.some((p) => p.pooledAt || p.ownerId !== me.id)) throw new 整批超上限(刚动过话);
    if (await 名下挂着移交(tx, [...new Set(现.map((p) => p.customerId))], me.id)) throw new 整批超上限(客户移交中项目话);
    if (!(await tx.user.findUnique({ where: { id: to }, select: { active: true } }))?.active) throw new 整批超上限(接手人刚停用话);
    if ((await 已在移交(tx, me.id, ids)).size) throw new 整批超上限(项目在移交中话);
    return tx.entHandover.create({
      data: { kind: "转让", fromUserId: me.id, toUserId: to, byUserId: me.id, customerIds: "[]", projectIds: JSON.stringify(ids), counts: JSON.stringify({ 项目: ids.length }), reason: 理由,
        ...(线.length ? { lineConfirm: JSON.stringify(线) } : {}),
        ...(待审 ? { status: 待审核, reviewerId: 发起时审核人(org, me.id) } : {}) },
    });
  })));
  if (!写.ok) return { ok: false, error: 写.超 };
  await (待审 ? 审核通知(me, 写.值.id) : 交接通知(me, 写.值.id, "发起"));
  const 接手 = (await prisma.user.findUnique({ where: { id: to }, select: { name: true } }))?.name ?? to;
  await recordAudit({
    user: me, action: "assign", entity: "Project", targets: { ids: [...ids] },
    summary: `把 ${ids.length} 个项目申请移交给「${接手}」，${待审 ? "直属上级审核通过、" : "等"}对方确认后才换负责人${理由 ? `（${理由}）` : ""}`,
    detail: { 交接: 写.值.id, 申请移交: true, fromUserId: me.id, toUserId: to, 项目: ids, ...(理由 ? { 转让原因: 理由 } : {}) },
  });
  return { ok: true, 移交: 待审 ? "待审核" : "待确认", 项目: ids.length };
}

/** 逐个核（不写库）：过了的收齐确认线，没过的带原因 */
export async function 核移交项目(me: { id: string; name: string; role: string }, ids: readonly string[], to: string, 看到的: Readonly<Record<string, string | null>>, 确认: unknown): Promise<{ 过: string[]; 线: 线确认[]; 没过: { id: string; 话: string }[] }> {
  const 过: string[] = [], 线: 线确认[] = [], 没过: { id: string; 话: string }[] = [];
  const 在走 = await 看全部(() => 已在移交(prisma, me.id, ids)); // 混着一个在移交的：只留下它、原因写给它，别的照转
  for (const id of ids) {
    if (在走.has(id)) { 没过.push({ id, 话: 项目在移交中话 }); continue; }
    const 本条 = Array.isArray(确认) ? (确认 as Partial<线确认>[]).filter((c) => c?.种 === "项目" && c.id === id) as 线确认[] : [];
    const r = await 改项目(me, id, { ownerId: to, 看到的: { ownerId: 看到的[id] }, ...(本条.length ? { 确认: 本条 } : {}) } as Parameters<typeof 改项目>[2], { 只核: true });
    if (r.要审核) { 过.push(id); 线.push(...r.要审核.线); }
    else 没过.push({ id, 话: r.ok ? "本来就是接手人负责" : r.撞 ? "负责人刚被改过，请刷新后重来" : r.error || "没转成" });
  }
  return { 过, 线, 没过 };
}
