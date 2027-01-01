/**
 * 名片原图上印着全号：这位客户的电话对看的人是打码的，名片图就不给打开（P-教练-05）。
 * 判断和页面上的电话同一把尺（号码脱敏器按客户 + 公海打码 + 兼教练放行），不另认角色。本人传的照看。
 * 名片 = 分类「名片」的；线索上的附件不分格（分类空着），按名片算；转到联系人以后 leadId 还在，照样认。
 */
import { prisma } from "@/lib/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 有规矩 } from "@/lib/house-rules";
import { 字段权限of } from "@/lib/biz-core/field-perm";
import { 号码脱敏器按客户, 兼教练放行号码, 藏全部号, 在公海的客户们 } from "@/lib/biz-core/phone-mask";

type 图 = { tag: string | null; contactId: string | null; leadId: string | null; userId: string | null };

const 是名片 = (a: 图) => a.tag === "名片" || (!!a.leadId && !a.tag);

/** 这位看的人对这位客户（没挂客户的：这个号）的电话是不是打码的 */
async function 电话打码(我: string, 客户: string | null, 号: string | null): Promise<boolean> {
  const 出 = (await 号码脱敏器按客户(客户 ? [客户] : [], 我))(客户);
  if (出 === 藏全部号) return true;
  if (客户 && (await 在公海的客户们([客户])).has(客户)) return true;
  const 放行 = await 兼教练放行号码(我);
  // 兼教练的页面出口按号码值认，客户没填电话时认不出，这里按客户认
  if (放行) return (await 字段权限of(我))("电话") === "藏" || !(客户 ? 放行.客户(客户) : !!号 && 放行.has(号));
  const 样 = "13800138000";
  return 出(样) !== 样;
}

/** 这几个附件里，这个人打不开的名片图 id */
export async function 打不开的名片(我: string, ids: string[]): Promise<Set<string>> {
  const 出 = new Set<string>();
  if (!有规矩("权限") || !ids.length) return 出;
  const 行们 = await 分段查(ids, (段) => prisma.attachment.findMany({ where: { id: { in: 段 } }, select: { id: true, tag: true, contactId: true, leadId: true, userId: true } }));
  const 要判 = 行们.filter((a) => 是名片(a) && a.userId !== 我 && (a.contactId ?? a.leadId));
  if (!要判.length) return 出;
  // 主人一次取齐，打不打码按客户记（没挂客户的按人记）：客户页几十位联系人时不逐个查库
  const 列 = { id: true, customerId: true, phone: true } as const;
  const 联系人ids = [...new Set(要判.flatMap((a) => a.contactId ?? []))], 线索ids = [...new Set(要判.flatMap((a) => (a.contactId ? [] : a.leadId ?? [])))];
  const 主们 = new Map([
    ...(await 分段查(联系人ids, (批) => prisma.contact.findMany({ where: { id: { in: 批 } }, select: 列 }))),
    ...(await 分段查(线索ids, (批) => prisma.lead.findMany({ where: { id: { in: 批 } }, select: 列 }))),
  ].map((x) => [x.id, x]));
  const 记 = new Map<string, boolean>();
  for (const a of 要判) {
    const 挂 = (a.contactId ?? a.leadId)!, 主 = 主们.get(挂), 键 = 主?.customerId ?? 挂;
    let 打 = 记.get(键);
    if (打 === undefined) 记.set(键, 打 = await 电话打码(我, 主?.customerId ?? null, 主?.phone ?? null));
    if (打) 出.add(a.id);
  }
  return 出;
}

/** 客户页「名片 N 张」那一格：名片一张都打不开的联系人，在张数上记一笔（页面据此不给点） */
export async function 标名片打不开<T extends Record<string, { 名片: number; 名片打不开?: boolean }>>(我: string, 各: T): Promise<T> {
  const 有 = Object.keys(各).filter((k) => 各[k].名片 > 0);
  if (!有规矩("权限") || !有.length) return 各;
  const 行们 = await 分段查(有, (段) => prisma.attachment.findMany({ where: { contactId: { in: 段 }, tag: "名片" }, select: { id: true, contactId: true } }));
  const 挡 = await 打不开的名片(我, 行们.map((r) => r.id));
  for (const k of 有) if (行们.filter((r) => r.contactId === k).every((r) => 挡.has(r.id))) 各[k].名片打不开 = true;
  return 各;
}
