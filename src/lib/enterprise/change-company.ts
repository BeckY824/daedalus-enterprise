/**
 * 联系人跳槽另建客户、把人一起带过去（T-1335）：建之前 / 事务前核一遍能不能带。只企业版。
 * 老客户归我、不在公海、我能改，联系人还在它名下且带这个号（主要联系人优先）；这个号还撞到别人的客户（本人没点过「不是」）照拦
 */
import type { Prisma } from "@/generated/prisma";
import { prisma, defaultClient } from "@/lib/prisma";
import type { requireUser } from "@/lib/auth";
import { 看全部, 读的我 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 有规矩 } from "@/lib/house-rules";
import { 号键 } from "@/lib/phone";
import { 验号码 } from "@/lib/biz-core/contact-format";
import { 全公司查号, 一行号全公司查, 撞号结论, type 验好的号 } from "@/lib/enterprise/contact-dedupe";
import { 二次新建挡号码, 撞的都点过否 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 能改, 换主事务 } from "@/lib/enterprise/switch-primary";

export type 可带的人 = { id: string; name: string; position: string | null; phone: string | null; wechat: string | null; email: string | null };
export type 换公司结论 =
  | { ok: true; 号: 验好的号; /** 跟着过去、查重要跳过的号键：TA 身上的全部号，还撞着别家的不算 */ 号键们: Set<string>; 原: { id: string; name: string; 日志名: string }; 联系人: 可带的人 }
  | { ok: false; error: string };

const 不归我 = "只能从自己名下、不在公海的客户把联系人带过来";
const 只在客户上 = "号码只记在客户本身、没有对应联系人，先到客户页给联系人记上";
const 人走了 = "这位联系人已不在这家名下（可能刚建好了）";

/** 号：先认 企业号码，没交就认联系人电话（按手机号验） */
export async function 核换公司(
  me: Awaited<ReturnType<typeof requireUser>>,
  原客户id: unknown,
  交的: { 企业号码?: { 类型: string; 值: string } | null; phone?: string | null },
  /** 真要建时交整份输入（转审批要留底）；只是看看能不能带时不给，不提审批 */
  建的?: unknown,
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
    select: { id: true, name: true, position: true, phone: true, wechat: true, email: true, contactMethods: { select: { kind: true, value: true, numberKey: true } } },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }],
  }));
  const 中 = 们.find((c) => 同号(c.phone) || c.contactMethods.some((m) => m.numberKey === 号.键));
  if (!中) return { ok: false, error: 同号(A.phone) ? 只在客户上 : 人走了 };

  // 只收紧：除了老客户，只有「我名下、不在公海」的不算撞；别人的、公海里的（哪怕负责人还是我）都按平常新建那套判，绕不过的点过「不是」也拦
  const 撞ids = (await 看全部(() => 全公司查号(prisma, 号.类型, 号.值, 号.键))).filter((id) => id !== 原客户id);
  const 其余 = 撞ids.length
    ? (await 看全部(() => 分段查(撞ids, (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { id: true, salesOwnerId: true, pool: { select: { customerId: true } } } })))).filter((c) => c.salesOwnerId !== me.id || c.pool).map((c) => c.id)
    : [];
  if (其余.length && !(await 撞的都点过否(prisma, me.id, 其余, 号.值))) return { ok: false, error: (await 撞号结论(prisma, 其余, me.id, await 读的我(defaultClient))).提示 };

  // TA 身上别的号（微信、邮箱、第二个手机）一起跟过去；还撞着别家客户的不放进来，照旧查重、照旧拦
  const 号键们 = new Set([号.键]);
  const 三格 = ([["phone", "手机号", 中.phone], ["wechat", "微信", 中.wechat], ["email", "邮箱", 中.email]] as const).flatMap(([kind, 类型, 值]) => {
    const r = 值 ? 验号码(类型, 值) : null;
    return r?.ok ? [{ kind, value: r.值, numberKey: r.键 }] : [];
  });
  for (const 行 of [...中.contactMethods, ...三格]) {
    if (!行.numberKey || 号键们.has(行.numberKey)) continue;
    const ids = await 看全部(() => 一行号全公司查(prisma, 行));
    if (ids.every((id) => id === 原客户id)) 号键们.add(行.numberKey);
  }

  // 手机号跟着人过去、表单里看不到：30 天内同号第二次新建的审批照样按它问
  const 手机们 = [中.phone, ...中.contactMethods.filter((m) => m.kind === "phone").map((m) => m.value)];
  const 挡 = 建的 ? await 二次新建挡号码(me, 手机们, 建的) : null;
  if (挡) return { ok: false, error: 挡 };

  const { contactMethods: _, ...联系人 } = 中;
  return { ok: true, 号, 号键们, 原: { id: 原客户id, name: 原.name, 日志名: 原.日志名 }, 联系人 };
}

type 换成 = Extract<换公司结论, { ok: true }>;
type 交的客户 = { phone?: string | null; 企业号码?: { 类型: string; 值: string } | null; extra?: Partial<Record<string, string | null>> };
const 档案号格 = [["whatsapp", "手机号"], ["wechat", "微信"], ["email", "邮箱"], ["alibabaId", "旺旺ID"]] as const;

/** 交给 saveCustomer 的客户里去掉带过去的号：号在联系人身上，新客户不拿它查重（老客户名下的旧记录会撞） */
export function 去掉带走的号<T extends 交的客户>(客户: T, 号键们: ReadonlySet<string>): T {
  const 同号 = (类型: string, 值: string | null | undefined) => {
    const r = 值 ? 验号码(类型, 值) : null;
    return !!r?.ok && 号键们.has(r.键);
  };
  const extra = 客户.extra && { ...客户.extra };
  for (const [列, 类型] of 档案号格) if (extra && 同号(类型, extra[列])) delete extra[列];
  return {
    ...客户,
    ...(同号("手机号", 客户.phone) ? { phone: "" } : {}),
    ...(客户.企业号码 && 同号(客户.企业号码.类型, 客户.企业号码.值) ? { 企业号码: null } : {}),
    ...(extra ? { extra } : {}),
  };
}

/** 事务里发现老客户或联系人已经变了：抛出去让整笔（含新客户）回滚 */
export class 换公司变了 extends Error {
  constructor() { super("老客户或这位联系人刚有变动（可能已经建过了），这次没有建。刷新后看看"); }
}

/** 这次换公司顺带改的姓名：填了且和原名不同才算，否则 null */
export function 换后姓名(原名: string, 填的?: string | null): string | null {
  const 新 = 填的?.trim();
  return 新 && 新 !== 原名 ? 新 : null;
}

/** 给「接着建」的 沿用联系人：事务里复查，再换主客户、设主要联系人；姓名、职位填了就写，电话、微信、邮箱只补空着的 */
export function 沿用换公司(
  me: { id: string },
  换: 换成,
  填的: { name?: string | null; position?: string | null; phone?: string | null; wechat?: string | null; email?: string | null },
) {
  return async (tx: Prisma.TransactionClient, customerId: string) => {
    const id = 换.联系人.id;
    const A = await tx.customer.findUnique({ where: { id: 换.原.id }, select: { salesOwnerId: true, pool: { select: { customerId: true } } } });
    // 条件更新顺带锁住这一行：连点两次时后到的等前一笔提交，再看已经不在老客户名下
    const { count } = await tx.contact.updateMany({ where: { id, customerId: 换.原.id, deletedAt: null }, data: { customerId: 换.原.id } });
    if (!A || A.salesOwnerId !== me.id || A.pool || !count) throw new 换公司变了();
    await 换主事务(tx, id, 换.原.id, customerId);
    const 现 = await tx.contact.findUniqueOrThrow({ where: { id }, select: { name: true, phone: true, wechat: true, email: true } });
    const 新名 = 换后姓名(现.name, 填的.name);
    await tx.contact.update({
      where: { id },
      data: {
        isPrimary: true,
        ...(新名 ? { name: 新名 } : {}),
        ...(填的.position ? { position: 填的.position } : {}),
        ...(!现.phone && 填的.phone ? { phone: 填的.phone } : {}),
        ...(!现.wechat && 填的.wechat ? { wechat: 填的.wechat } : {}),
        ...(!现.email && 填的.email ? { email: 填的.email } : {}),
      },
    });
    return { id };
  };
}
