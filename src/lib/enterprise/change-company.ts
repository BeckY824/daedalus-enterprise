/**
 * 联系人跳槽另建客户、把人一起带过去（T-1335）：建之前 / 事务前核一遍能不能带。只企业版。
 * 老客户归我、不在公海、我能改，联系人还在它名下且带这个号（主要联系人优先）；这个号还撞到别人的客户（本人没点过「不是」）照拦
 */
import { prisma, defaultClient } from "@/lib/prisma";
import type { requireUser } from "@/lib/auth";
import { 看全部, 读的我 } from "@/lib/team-scope";
import { 有规矩 } from "@/lib/house-rules";
import { 号键 } from "@/lib/phone";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 全公司查号, 撞号结论, type 验好的号 } from "@/lib/enterprise/contact-dedupe";
import { 点过不是的客户 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 能改 } from "@/lib/enterprise/switch-primary";

export type 可带的人 = { id: string; name: string; position: string | null; phone: string | null; wechat: string | null; email: string | null };
export type 换公司结论 =
  | { ok: true; 号: 验好的号; 原: { id: string; name: string; 日志名: string }; 联系人: 可带的人 }
  | { ok: false; error: string };

const 不归我 = "只能从自己名下、不在公海的客户把联系人带过来";
const 只在客户上 = "号码只记在客户本身、没有对应联系人，先到客户页给联系人记上";
const 人走了 = "这位联系人已不在这家名下（可能刚建好了）";

/** 号：先认 企业号码，没交就认联系人电话（按手机号验） */
export async function 核换公司(
  me: Awaited<ReturnType<typeof requireUser>>,
  原客户id: unknown,
  交的: { 企业号码?: { 类型: string; 值: string } | null; phone?: string | null },
): Promise<换公司结论> {
  if (!有规矩("客户")) return { ok: false, error: "这个版本没有换公司带联系人" };
  const 验 = 交的.企业号码 ? 验号码(交的.企业号码.类型, 交的.企业号码.值) : 验号码("手机号", 交的.phone ?? "");
  if (!验.ok) return { ok: false, error: 验.提示 };
  const 号: 验好的号 = { 类型: 验.类型, 值: 验.值, 键: 验.键 };
  if (typeof 原客户id !== "string" || !原客户id) return { ok: false, error: 不归我 };
  const A = await 看全部(() => prisma.customer.findUnique({ where: { id: 原客户id }, select: { phone: true, salesOwnerId: true, pool: { select: { customerId: true } } } }));
  if (!A || A.salesOwnerId !== me.id || A.pool) return { ok: false, error: 不归我 };
  const 原 = await 能改(me, 原客户id);
  if (!原.ok) return 原;

  const 是手机 = 号.类型 === "手机号";
  const 同号 = (p: string | null) => 是手机 && !!p && 号键(p) === 号键(号.值);
  const 们 = await 看全部(() => prisma.contact.findMany({
    where: { customerId: 原客户id, deletedAt: null },
    select: { id: true, name: true, position: true, phone: true, wechat: true, email: true, contactMethods: { select: { numberKey: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }],
  }));
  const 中 = 们.find((c) => 同号(c.phone) || c.contactMethods.some((m) => m.numberKey === 号.键));
  if (!中) return { ok: false, error: 同号(A.phone) ? 只在客户上 : 人走了 };

  // 只收紧：别人名下（含公海）带这个号的客户照拦，本人点过「不是」的除外
  const 撞ids = (await 看全部(() => 全公司查号(prisma, 号.类型, 号.值, 号.键))).filter((id) => id !== 原客户id);
  const 别人的 = 撞ids.length
    ? (await 看全部(() => prisma.customer.findMany({ where: { id: { in: 撞ids } }, select: { id: true, salesOwnerId: true } }))).filter((c) => c.salesOwnerId !== me.id).map((c) => c.id)
    : [];
  const 点过 = await 点过不是的客户(prisma, me.id, 别人的, 号.值);
  const 剩 = 别人的.filter((id) => !点过.has(id));
  if (剩.length) return { ok: false, error: (await 撞号结论(prisma, 剩, me.id, await 读的我(defaultClient))).提示 };

  const { contactMethods: _, ...联系人 } = 中;
  return { ok: true, 号, 原: { id: 原客户id, name: 原.name, 日志名: 原.日志名 }, 联系人 };
}
