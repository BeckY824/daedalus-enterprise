/** 建档 / 只建客户里「别的类型的号」的查重和落库（从 projects/actions.ts 原样搬出，行为不变） */
import type { Prisma } from "@/generated/prisma";
import { prisma, defaultClient } from "@/lib/prisma";
import { 读的我 } from "@/lib/team-scope";
import { 撞的都点过否 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 撞号结论, 一行号全公司查 } from "@/lib/enterprise/contact-dedupe";
import { 号码种类表, 种类叫法, type 验好的行 } from "@/lib/enterprise/customer-v2-db";
import { 公海话按角色 } from "@/lib/enterprise/pool-say";

/**
 * 别的类型的号（座机、WhatsApp、传真、Telegram、自定的）也全公司查重（11-17）：座机、WhatsApp 和手机共用号键，
 * 撞了客户电话、联系人、子表里的同号都算；在用的撞了说首条那位（同第一行号码的提示）。没撞回 null
 */
export async function 别的号撞了(行们: readonly 验好的行[], 我: string): Promise<string | null> {
  if (!行们.length) return null;
  const 表 = await 号码种类表();
  for (const 行 of 行们) {
    const ids = await 一行号全公司查(prisma, 行);
    const 论 = ids.length && !(await 撞的都点过否(prisma, 我, ids, 行.value)) ? await 撞号结论(prisma, ids, 我, await 读的我(defaultClient), 行.value) : null;
    if (论 && 论.状态 !== "首次录入") return `联系人${种类叫法(表, 行.kind)}：${await 公海话按角色(论.提示, { id: 我 }, { 类型: 行.kind, 值: 行.value, 键: 行.numberKey })}`;
  }
  return null;
}
export async function 记别的号行(tx: Prisma.TransactionClient, customerId: string, contactId: string | null, 行们: readonly 验好的行[], 沿用的人?: string) {
  // 换公司：联系人身上已有的同类同号跟着过来了，不再记一行
  const 已有 = 沿用的人 ? await tx.contactMethod.findMany({ where: { contactId: 沿用的人 }, select: { kind: true, numberKey: true } }) : [];
  for (const 行 of 行们) {
    if (已有.some((h) => h.kind === 行.kind && h.numberKey === 行.numberKey)) continue;
    await tx.contactMethod.create({ data: { customerId, contactId, kind: 行.kind, value: 行.value, numberKey: 行.numberKey, formatStatus: "ok", region: 行.region } });
  }
}
