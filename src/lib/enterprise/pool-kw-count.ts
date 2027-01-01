/**
 * 带关键词的各组数（1216 关键词提速）：和没关键词的拆开数一样进短时缓存（键 = 整句 + 全部参数，参数里有词、词对上的项目名单、这个人的回避名单，
 * 条件完全一样的才共用；翻页、切页签、换快捷都是同一句，不再每次现数）；只认公海数依赖那几张表的写，原生 SQL 写、事务收尾照旧全部作废。
 * 默认隐藏生效时两份一句出（分组数含隐SQL），不再默认、开关打开各扫一遍
 */
import { prisma } from "@/lib/prisma";
import { 分组数SQL, 分组数含隐SQL, type 客户行筛 } from "./unified-pool-sql";
import { 缓存分组数, 计数存活毫秒 } from "@/lib/pool-count-cache";

/** 公海各组数只取决于这几张表（unified-pool-sql.ts 里 FROM / JOIN 的全部表，CustomerSearch 由触发器跟着 Customer 走）：别的表的写不再让 15 秒的数缓存作废；原生 SQL 写、事务收尾不知道写了谁，照旧全部作废 */
export const 公海数依赖 = ["Customer", "CustomerPool", "Project", "ProjectMember", "CustomerOwnerLog", "CustomerPoolRating"] as const;

/**
 * 带关键词的整句 + 参数可以很长（回避名单、项目名对上的 id 名单动辄几十万字符），15 秒内集中搜很多不同的词会把键本身堆成几十 MB：
 * 键改成摘要 = 两个不同种子的 53 位散列（共约 106 位）+ 原长，不存原文；两份都对上才算同一句，碰撞概率可忽略。
 * 散列放在这里而不放 pool-count-cache.ts（那个文件进浏览器包，不能引 node:crypto）
 */
function 散列(串: string, 种子: number): number {
  let h1 = 0xdeadbeef ^ 种子, h2 = 0x41c6ce57 ^ 种子;
  for (let i = 0; i < 串.length; i++) {
    const c = 串.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
export function 摘要键(sql: string, 值: readonly unknown[]): string {
  const 原 = JSON.stringify([sql, 值]);
  return `kw:${原.length}:${散列(原, 0).toString(36)}:${散列(原, 0x9e3779b9).toString(36)}`;
}

export type 分组行 = { 属性: string; 快捷: string | null; 不全: number | bigint | null; n: number | bigint };

export function 现数分组(筛: 客户行筛): Promise<分组行[]> {
  const q = 分组数SQL(筛);
  return 缓存分组数(摘要键(q.sql, q.值), [], () => prisma.$queryRawUnsafe<分组行[]>(q.sql, ...q.值), 计数存活毫秒, 公海数依赖);
}

/** 默认各组（不含已隐藏）+ 被隐藏数（同一套筛选下开关打开多出来的） */
export async function 现数分组带隐(筛: 客户行筛): Promise<{ 默认: 分组行[]; 隐藏数: number }> {
  const q = 分组数含隐SQL(筛);
  const 行 = await 缓存分组数(摘要键(q.sql, q.值), [], () => prisma.$queryRawUnsafe<(分组行 & { 隐: number | bigint | null })[]>(q.sql, ...q.值), 计数存活毫秒, 公海数依赖);
  const 默认 = 行.filter((r) => Number(r.隐 ?? 0) === 0).map(({ 属性, 快捷, 不全, n }) => ({ 属性, 快捷, 不全, n }));
  return { 默认, 隐藏数: 行.filter((r) => Number(r.隐 ?? 0) !== 0).reduce((a, r) => a + Number(r.n), 0) };
}
