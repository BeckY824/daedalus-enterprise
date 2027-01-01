/** 全公司查重里「只比联系人表」的那一段，从 contact-dedupe.ts 拆出来（那边到行数上限了） */
import type { Prisma } from "@/generated/prisma";
import type { prisma } from "@/lib/prisma";
import { 号键SQL } from "@/lib/biz-core/phone-dedupe";
import { 在看已删 } from "@/lib/biz-core/soft-delete-core";

type 库 = Prisma.TransactionClient | typeof prisma;

/** 联系人邮箱的索引只收填了邮箱的行（20261223173000）：按邮箱比的句子前面带上这半句，查询计划才认；比的键都不空，结果不变 */
export const 有邮箱SQL = `"email" <> '' AND `;

/**
 * 联系人表里号码对得上的客户 id。联系人的电话存的是人填的原样，按号键比；国内号顺带认带 86 的写法。
 * 回收站里的联系人不算（P9）；包在 看已删 里（回收站里查号）连回收站里的一起算——裸 SQL 不经过软删扩展，这里自己认
 */
export async function 联系人里的(db: 库, 类型: "手机号" | "邮箱" | "微信", 键: string): Promise<string[]> {
  const 未删 = 在看已删() ? "" : `"deletedAt" IS NULL AND `;
  if (类型 === "手机号") {
    const 键们 = /^\d{11}$/.test(键) ? [键, `86${键}`] : [键];
    const 行 = await db.$queryRawUnsafe<{ id: string }[]>(
      `SELECT DISTINCT "customerId" AS id FROM "Contact" WHERE ${未删}${号键SQL('"phone"')} IN (${键们.map(() => "?").join(", ")})`, ...键们);
    return 行.map((r) => r.id);
  }
  const 列 = 类型 === "邮箱" ? "email" : "wechat";
  const 行 = await db.$queryRawUnsafe<{ id: string }[]>(`SELECT DISTINCT "customerId" AS id FROM "Contact" WHERE ${未删}${列 === "email" ? 有邮箱SQL : ""}lower(trim("${列}")) = ?`, 键);
  return 行.map((r) => r.id);
}
