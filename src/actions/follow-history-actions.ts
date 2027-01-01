"use server";

import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { 有规矩 } from "@/lib/house-rules";
import { 客户沟通汇总, 客户沟通汇总一条, 客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 我写的沟通, 汇总按档收 } from "@/lib/enterprise/pool-line-own-talk";
import { 别线公海只读 } from "@/lib/biz-core/pool-line-view";
import { 在公海的客户们 } from "@/lib/biz-core/phone-mask";
import { 按客户打过码 } from "@/lib/biz-core/name-mask";
import { followHistoryInclude, followHistoryOrder, serializeFollowHistory } from "@/lib/biz-core/follow-history-query";

export type FollowHistoryCursor = { occurredAt: string; id: string };
const validId = (id: unknown): id is string => typeof id === "string" && id.length > 0 && id.length <= 256;
const unavailable = { ok: false as const, error: "这位客户不存在或当前账号无权查看，请刷新确认" };
const 游标坏了 = { ok: false as const, error: "历史记录页码已失效，请刷新记录" };
const 游标对 = (before: FollowHistoryCursor | undefined) => before === undefined || (!!before && validId(before.id) && typeof before.occurredAt === "string"
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(before.occurredAt)
  && Number.isFinite(new Date(before.occurredAt).getTime()) && new Date(before.occurredAt).toISOString() === before.occurredAt);

/** 别线公海客户：只回本人写的；一条本人写的都没有 = 照旧拒绝 */
const 我写的一页of = async (me: { id: string; role?: string }, customerId: string, before?: FollowHistoryCursor) => {
  const { rows, hasMore } = await 我写的沟通(me, { customerId }, before);
  return rows.length || before ? { ok: true as const, rows, hasMore } : unavailable;
};
const 我写的一条of = async (me: { id: string; role?: string }, customerId: string, id: string) => {
  const [row] = (await 我写的沟通(me, { customerId }, undefined, id)).rows;
  return row ? { ok: true as const, row } : unavailable;
};

/** 使用不可变的排序边界，不依赖游标那条记录仍存在。所有查询继续经过租户/业务员限定。 */
export async function loadFollowHistory(customerId: string, before?: FollowHistoryCursor) {
  const me = await requireUser();
  if (!validId(customerId)) return unavailable;
  if (!游标对(before)) return 游标坏了;
  if (!await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } })) return unavailable;
  // 别线公海客户（公海按业务线开着）：只回本人写的（T-0766），号码打码
  if (await 别线公海只读(me, customerId)) return 我写的一页of(me, customerId, before);
  // 企业版：挂在我看不到的项目上的沟通不出（同客户页沟通记录，审核 11-18 权限 P1-5）
  const 可见 = await 客户跟进可见条件(me, customerId);
  const rows = await prisma.followUp.findMany({
    where: { customerId, ...(可见 ? { AND: [可见] } : {}), ...(before ? { OR: [
      { occurredAt: { lt: new Date(before.occurredAt) } },
      { occurredAt: new Date(before.occurredAt), id: { lt: before.id } },
    ] } : {}) },
    orderBy: followHistoryOrder, take: 51, include: followHistoryInclude,
  });
  const 公海 = (await 在公海的客户们([customerId])).has(customerId);
  const 出 = await 汇总按档收(me, rows.slice(0, 50).map((r) => serializeFollowHistory(r, 公海)), customerId);
  return { ok: true as const, rows: await 按客户打过码(出, customerId), hasMore: rows.length > 50 };
}

/**
 * 企业版客户页「沟通记录」翻页（只读汇总：客户本身的老跟进 + 我看得到的各项目的跟进，lib/enterprise/customer-follow-feed.ts）。
 * 客户先过一遍限定（看不到客户 = 什么都不给），项目再按项目可见范围滤。
 */
export async function loadCustomerFeed(customerId: string, before?: FollowHistoryCursor) {
  const me = await requireUser();
  if (!有规矩("跟进")) return unavailable;
  if (!validId(customerId)) return unavailable;
  if (!游标对(before)) return 游标坏了;
  if (!await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } })) return unavailable;
  // 别线公海客户（公海按业务线开着）：只回本人写的（T-0766），号码打码
  if (await 别线公海只读(me, customerId)) return 我写的一页of(me, customerId, before);
  const r = await 按客户打过码(await 客户沟通汇总(me, customerId, before), customerId);
  return { ok: true as const, ...r };
}

/** 编辑/撤销旧页记录后只重读该条，不把整段历史下载回浏览器。 */
export async function readFollowHistoryRow(customerId: string, id: string) {
  const me = await requireUser();
  if (!validId(customerId) || !validId(id)) return unavailable;
  if (!await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } })) return unavailable;
  // 别线公海客户（公海按业务线开着）：只回本人写的（T-0766），号码打码
  if (await 别线公海只读(me, customerId)) return 我写的一条of(me, customerId, id);
  const 可见 = await 客户跟进可见条件(me, customerId);
  const row = await prisma.followUp.findFirst({ where: { id, customerId, ...(可见 ? { AND: [可见] } : {}) }, include: followHistoryInclude });
  const 公海 = row ? (await 在公海的客户们([customerId])).has(customerId) : false;
  return { ok: true as const, row: row ? await 按客户打过码((await 汇总按档收(me, [serializeFollowHistory(row, 公海)], customerId))[0], customerId) : null };
}

/**
 * 企业版客户页「沟通记录」改完一条后重读这一条：走汇总那条（客户沟通汇总一条），带回 项目 / 附件 / 本人售后 / 本人可改到 / 已修改，
 * 翻页翻出来的那条改完不丢这几格（11-25 复审）。限定同 loadCustomerFeed
 */
export async function readCustomerFeedRow(customerId: string, id: string) {
  const me = await requireUser();
  if (!有规矩("跟进")) return unavailable;
  if (!validId(customerId) || !validId(id)) return unavailable;
  if (!await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true } })) return unavailable;
  // 别线公海客户（公海按业务线开着）：只回本人写的（T-0766），号码打码
  if (await 别线公海只读(me, customerId)) return 我写的一条of(me, customerId, id);
  return { ok: true as const, row: await 按客户打过码(await 客户沟通汇总一条(me, customerId, id), customerId) };
}
