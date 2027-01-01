/**
 * 换主客户的两份助手（T-1335 从 customers/[id]/contact-link-actions.ts 原样搬出，行为不变）："use server" 文件不能直接导出助手，
 * 换公司带联系人那一路（change-company.ts 一侧）也要用
 */
import type { Prisma } from "@/generated/prisma";
import { prisma, defaultClient } from "@/lib/prisma";
import type { requireUser } from "@/lib/auth";
import { 同事的客户, 只读话 } from "@/lib/team-scope";
import { 客户事项挡 } from "@/lib/enterprise/follow-perm";
import { 客户显名, 全称或显名, 显名列 } from "@/lib/enterprise/customer-title";

/** 能不能在这位客户身上挂 / 解联系人：看得到、不是只读的同事客户 / 虚线下属客户，且过 客户事项挡（能改这位客户） */
export async function 能改(me: Awaited<ReturnType<typeof requireUser>>, id: string): Promise<{ ok: true; name: string; 日志名: string } | { ok: false; error: string }> {
  if (typeof id !== "string" || !id) return { ok: false, error: "请选一位客户" };
  const c = await prisma.customer.findUnique({ where: { id }, select: 显名列 });
  if (!c) return { ok: false, error: "这位客户已经不在了（或你看不到），刷新看看" };
  if (await 同事的客户(defaultClient, id)) return { ok: false, error: await 只读话(defaultClient) };
  const 挡 = await 客户事项挡(me, id);
  if (挡) return { ok: false, error: 挡 };
  // 全称选填（11-19）：提示里叫显名（简称 → 全称 → 客户编号），日志里叫全称或显名（有全称照旧写全称），都不出空引号
  return { ok: true, name: 客户显名(c), 日志名: 全称或显名(c) };
}

/** 换主客户的事务体（权限由调用方先过 能改）：联系人和号码跟到新主客户、摘掉主要联系人，新旧两位各留一行挂靠 */
export async function 换主事务(tx: Prisma.TransactionClient, contactId: string, 原: string, 新: string): Promise<void> {
  await tx.contact.update({ where: { id: contactId }, data: { customerId: 新, isPrimary: false } });
  await tx.contactMethod.updateMany({ where: { contactId }, data: { customerId: 新 } });
  for (const customerId of [原, 新]) {
    await tx.contactCustomer.upsert({
      where: { contactId_customerId: { contactId, customerId } },
      create: { contactId, customerId },
      update: {},
    });
  }
}
