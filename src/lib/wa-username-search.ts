/**
 * 按 WhatsApp 用户名搜（T-0918）：号码子表 kind = wa_username，带不带 @、大小写都搜得到。
 * 照电话 / WhatsApp 的规矩：电话「藏」着的人不比（调用方按 比号 判，不要调），公海客户名下只认整串。行很少，走 kind 索引前缀
 */
import { prisma } from "./prisma";
import { 池内SQL, 池外SQL } from "./search-pool-sql";
import { 包含模式 } from "./search-keyword";
import { WA用户名种类 } from "./enterprise/wa-username";

const 子查询 = (取: "customerId" | "contactId", 公海SQL: (列: string) => string) =>
  `SELECT m."${取}" FROM "ContactMethod" m CROSS JOIN "Contact" mt ON mt.id = m."contactId" WHERE mt."deletedAt" IS NULL AND m.kind = '${WA用户名种类}' AND ltrim(m.value, '@') GLOB ? AND ${公海SQL(取 === "contactId" ? 'mt."customerId"' : 'm."customerId"')}`;
/** 池外按包含、池内按整串；词去掉开头的 @ 是空的就不比 */
const 两句 = (取: "customerId" | "contactId", 词: string) => {
  const k = 词.trim().replace(/^[@＠]+/, "");
  if (!k) return [];
  const 含 = 包含模式(k, true);
  return [{ sql: 子查询(取, 池外SQL), 参: 含 }, { sql: 子查询(取, 池内SQL), 参: 含.slice(1, -1) }];
};

/** 客户搜索那几句（表别名 c） */
export const 用户名搜客户句们 = (词: string): { sql: string; values: unknown[] }[] =>
  两句("customerId", 词).map((x) => ({ sql: `c.id IN (${x.sql})`, values: [x.参] }));

/** 对上这个词的联系人 id */
export async function 用户名搜联系人ids(词: string): Promise<string[]> {
  const 们 = await Promise.all(两句("contactId", 词).map((x) => prisma.$queryRawUnsafe<{ contactId: string }[]>(x.sql, x.参)));
  return 们.flat().map((r) => r.contactId);
}
