/**
 * 原负责人回避名单（公海回避）：类型和取名单。原在 visibility.ts / team-scope.ts，超行数基线挪到这里，那两处照旧转出
 */
import type { PrismaClient } from "@/generated/prisma";
import { 分片 } from "@/lib/sql-chunk";
import { 冷却起点 } from "@/lib/biz-core/pool-cooldown";

/**
 * 原负责人回避（11-03 用户定：原负责人退到公海，他就看不到客户和项目）。范围里算好带下来，钩子里不现查（enterprise/visibility.ts 公海回避of）。
 * E-417 包 2 起认 Customer / Project 的 poolPrevOwnerId 两列（放进公海时写的最近一次放进公海的人）：
 * 客户 = 他放走的公海客户 + 他放回项目所在的公海客户；项目 = 他放回的公海项目 + 他放走的公海客户下面的项目。
 * 名单过上限是 null：退回按列写的条件（和名单同一口径，不再多挡、没有例外），裸 SQL 快路走回 Prisma。没东西要回避的人没有这一项，查询不多任何条件。
 */
export type 公海回避 = { 本人: string; /** E-978 原负责人 90 天冷却的起点：进公海时刻 >= 它的才回避，更早的（满 90 天）放行；名单过上限退回按列写的条件时用 */ 冷却起点?: Date; 客户: string[] | null; 项目: string[] | null; /** 名单过上限时另加的一段：所在客户还在他冷却里的公海项目（T-0975，条件由 return-cooldown-db.ts 给） */ 冷却客户项目?: Record<string, unknown>; /** 市场成员创建人：自己建的项目不被回避挡（E-855 / E-857） */ 创建人豁免?: boolean };

/** 回避名单的上限：再多 NOT IN 又长又慢、也怕碰 SQLite 参数上限（否定条件不能拆批），退回按关联写的条件 */
export const 回避名单上限 = 100;

/**
 * 这个人要回避哪些公海客户和项目（11-03 用户定：原负责人退到公海，他就看不到客户和项目）。
 * E-417 包 2 起只认 Customer.poolPrevOwnerId / Project.poolPrevOwnerId 两列（放进公海时写的「最近一次放进公海的人」，
 * 曾负责、后来转走的不是它；不再从留痕、负责人推算）：
 *   - 客户：在公海、没删、客户列是他（只认客户列，11-27：他只放回了客户名下的某个项目、客户是别人放回的，客户不回避，他能看到、领得到；
 *     领客户整包带走公海项目时不看回避，含他自己放出的项目，X-36；项目照旧藏）
 *   - 项目：没删、项目在公海且项目列是他；或所在客户在公海、没删，客户列是他（客户在公海，下面的项目都算回避）
 * 别人领走客户、项目后自然从名单出来（不在公海就不算）。什么都没有的人回 undefined，查询不多任何条件。
 * 名单（客户 / 项目 id）不超上限就带下来，裸 SQL 快路 NOT IN；过上限是 null，team-scope 退回按列写的条件（回避客户条件 / 回避项目条件，
 * 和这里同一口径，不再有「多挡」和例外）。db 是底层 defaultClient（不过软删扩展），自己带 deletedAt
 */
export async function 公海回避of(db: PrismaClient, id: string, 创建人豁免 = false): Promise<公海回避 | undefined> {
  const { 原负责人回避, 一批id数 } = await import("@/lib/project-core/pool-owner");
  if (!原负责人回避()) return undefined;
  const 起点 = 冷却起点(undefined, (await (await import("@/lib/biz-core/return-cooldown-setting")).读冷却天数(db))); // E-978：进公海满冷却天数的不回避（名单和按列写的条件同一个起点）
  const 他的客户 = (await db.customer.findMany({ where: { poolPrevOwnerId: id, pool: { is: { at: { gte: 起点 } } }, deletedAt: null }, select: { id: true }, take: 回避名单上限 + 1 })).map((c) => c.id);
  // 他放回的公海项目（只进项目回避，不连带回避所在客户）
  const 他的项目 = await db.project.findMany({
    where: { poolPrevOwnerId: id, pooledAt: { gte: 起点 }, deletedAt: null },
    select: { id: true },
    take: 回避名单上限 + 1,
  });
  const 客户们 = new Set<string>(他的客户);
  const 项目们 = new Set<string>(他的项目.map((p) => p.id));
  // 客户在公海，下面的项目都算回避。名单超上限就退回按列写的条件，不用数全
  // 客户本身超上限（take 只取了前 101 位）时项目名单不完整，不扫、直接 null，走按列写的条件
  const 客户超 = 他的客户.length > 回避名单上限;
  for (const 段 of 分片(客户超 ? [] : 他的客户, 一批id数)) {
    if (项目们.size > 回避名单上限) break;
    const 行 = await db.project.findMany({ where: { customerId: { in: 段 }, deletedAt: null }, select: { id: true }, take: 回避名单上限 + 1 });
    for (const r of 行) 项目们.add(r.id);
  }
  const { 冷却客户的公海项目带条件 } = await import("@/lib/biz-core/return-cooldown-db");
  // 所在客户还在他 90 天冷却里、客户已归别人的公海项目（T-0975）：同样看不到；创建人豁免由 回避项目条件 放过
  const 冷客 = await 冷却客户的公海项目带条件(db, id, 回避名单上限);
  for (const p of 冷客.ids) 项目们.add(p);
  if (!客户们.size && !项目们.size) return undefined;
  return {
    本人: id,
    冷却起点: 起点,
    客户: 客户超 ? null : [...客户们],
    项目: 客户超 || 项目们.size > 回避名单上限 ? null : [...项目们],
    ...(冷客.条件 ? { 冷却客户项目: 冷客.条件 } : {}),
    // 市场成员创建人自己建的项目：回避只拦领、不拦看（E-855 / E-857），项目那一段（回避项目条件）放过他建的
    ...(创建人豁免 ? { 创建人豁免: true } : {}),
  };
}
