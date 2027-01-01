/**
 * 企业版导入 · 整批撤回：这一批新建的联系人，导入之后有人给他补过东西的不删（T-1600）。
 * 联系人主表那几格由「读现值 / 一致吗」比过；这里看落在别的表上、比不出来的三样：
 *   - 联系方式子表里有这一批没写过的号；
 *   - 关联着项目：导入从不写项目关联表，这一批建的项目又先退掉了，走到这里还剩的都是人关联的；
 *   - 挂在主客户以外的客户上：导入和恢复只写主客户那一行，别的都是人挂的。
 * 三样并成一条查询，各走 contactId 的索引；只有见到主表对不上的号，才再查这一批落号时补进子表的
 */
import { Prisma } from "@/generated/prisma";
import { 号码库类型, 跨类键, type 验好的号 } from "../enterprise/contact-dedupe";
import { 验号码 } from "@/lib/biz-core/contact-format";
import { 号码行 } from "./apply";
import { 解 } from "./revert-parts";
import type { 值表 } from "./values";

export const 联系人加过号话 = "导入之后又给他加过联系方式";
export const 联系人关联项目话 = "有人把他关联到了项目";
export const 联系人挂别家话 = "他还挂在别的客户上";

type 查到 = { 类: string; kind: string | null; value: string | null; numberKey: string | null };

/** 导入写进主表的这一格，记进子表时是哪一行；座机这类验不过的不进子表，人原样再存一遍才会有，按跨类键认 */
export function 是写过的(行: Pick<查到, "kind" | "value" | "numberKey">, 写过: 值表): boolean {
  for (const [列, 类型, 类] of [["phone", "手机号", "phone"], ["email", "邮箱", "email"], ["wechat", "微信", "wechat"]] as const) {
    const 原 = 写过[列];
    if (!原) continue;
    const r = 验号码(类型, String(原));
    if (r.ok && r.键 && 行.kind === 类 && 行.numberKey === r.键) return true;
    if (列 === "phone" && 行.kind === "landline" && 跨类键(String(原)).键 === 跨类键(行.value ?? "").键) return true;
  }
  return false;
}

/** 有人补过东西 → 原因；没有 → null */
export async function 联系人补过(tx: Prisma.TransactionClient, id: string, 写过: 值表, 批次Id: string): Promise<string | null> {
  const 们 = await tx.$queryRaw<查到[]>(Prisma.sql`
    SELECT '号' AS "类", "kind", "value", "numberKey" FROM "ContactMethod" WHERE "contactId" = ${id}
    UNION ALL SELECT '项目', NULL, NULL, NULL FROM "ProjectContact" WHERE "contactId" = ${id}
    UNION ALL SELECT '客户', NULL, NULL, NULL FROM "ContactCustomer" l JOIN "Contact" c ON c."id" = l."contactId" WHERE l."contactId" = ${id} AND l."customerId" <> c."customerId"`);
  const 生号 = 们.filter((x) => x.类 === "号" && !是写过的(x, 写过));
  if (生号.length) {
    const 补的 = await tx.entImportRow.findMany({ where: { entity: 号码行, targetId: id, batchId: 批次Id, kind: "create", undo: null }, select: { written: true } });
    const 自己的 = new Set(补的.map((r) => 解<验好的号 | null>(r.written, null)?.键));
    if (生号.some((x) => x.kind !== 号码库类型.手机号 || !自己的.has(x.numberKey ?? ""))) return 联系人加过号话;
  }
  if (们.some((x) => x.类 === "项目")) return 联系人关联项目话;
  return 们.some((x) => x.类 === "客户") ? 联系人挂别家话 : null;
}

/** 这一批建的联系人撤回时留下了：导入给他带的号也留着，不只剩人补的那个 */
export async function 联系人留下了(tx: Prisma.TransactionClient, id: string, 批次Id: string): Promise<boolean> {
  return !!(await tx.entImportRow.findFirst({ where: { batchId: 批次Id, entity: "contact", targetId: id, kind: "create", undo: "留下" }, select: { id: true } }));
}
