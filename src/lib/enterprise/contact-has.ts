/**
 * 客户有没有电话、有没有微信邮箱：公海页「有无电话」列和认领评级共用这一套（E-628 三、T-1176）。
 * 四处任一有值就算有：联系人主表、联系方式子表、外贸档案、客户自己的老电话格（只有电话）。回收站里的联系人不算。号码本身不出库，只回客户 id
 */
import type { Prisma } from "@/generated/prisma";

const 查法 = {
  电话: { 联系人: ["phone"], 子表: "'phone','landline','whatsapp','fax'", 档案: ["whatsapp"], 客户: ["phone"] },
  微信邮箱: { 联系人: ["wechat", "email"], 子表: "'wechat','email','wangwang'", 档案: ["wechat", "email"], 客户: [] },
} as const;

/** ids 一批的量由调用方控制。db 给事务客户端时在事务里读 */
export async function 有联系方式们(db: Pick<Prisma.TransactionClient, "$queryRawUnsafe">, ids: readonly string[], 类: keyof typeof 查法): Promise<Set<string>> {
  const 法 = 查法[类];
  const 有值 = (列们: readonly string[]) => `(${列们.map((列) => `TRIM(COALESCE(${列}, '')) <> ''`).join(" OR ")})`;
  const 批 = JSON.stringify(ids);
  const 句 = [
    `SELECT customerId AS id FROM "Contact" WHERE customerId IN (SELECT value FROM json_each(?)) AND deletedAt IS NULL AND ${有值(法.联系人)}`,
    `SELECT m.customerId FROM "ContactMethod" m LEFT JOIN "Contact" c ON c.id = m.contactId
       WHERE m.customerId IN (SELECT value FROM json_each(?)) AND m.kind IN (${法.子表}) AND TRIM(m.value) <> '' AND (m.contactId IS NULL OR c.deletedAt IS NULL)`,
    `SELECT customerId FROM "CustomerExtra" WHERE customerId IN (SELECT value FROM json_each(?)) AND ${有值(法.档案)}`,
    ...(法.客户.length ? [`SELECT id FROM "Customer" WHERE id IN (SELECT value FROM json_each(?)) AND ${有值(法.客户)}`] : []),
  ];
  const 行 = await db.$queryRawUnsafe<{ id: string }[]>(句.join("\n UNION "), ...句.map(() => 批));
  return new Set(行.map((r) => r.id));
}
