/**
 * 带关键词的各组数（1216 关键词提速）：和没关键词的拆开数一样进短时缓存（键 = 整句 + 全部参数，参数里有词、词对上的项目名单、这个人的回避名单，
 * 条件完全一样的才共用；翻页、切页签、换快捷都是同一句，不再每次现数）；只认公海数依赖那几张表的写，原生 SQL 写、事务收尾照旧全部作废。
 * 默认隐藏生效时两份一句出（分组数含隐SQL），不再默认、开关打开各扫一遍
 */
import { prisma } from "@/lib/prisma";
import { 分组数SQL, 分组数含隐SQL, type 客户行筛 } from "./unified-pool-sql";
import { 缓存分组数, 计数存活毫秒 } from "./pool-count-cache";

/** 公海各组数只取决于这几张表（unified-pool-sql.ts 里 FROM / JOIN 的全部表，CustomerSearch 由触发器跟着 Customer 走）：别的表的写不再让 15 秒的数缓存作废；原生 SQL 写、事务收尾不知道写了谁，照旧全部作废 */
export const 公海数依赖 = ["Customer", "CustomerPool", "Project", "ProjectMember", "CustomerOwnerLog"] as const;

export type 分组行 = { 属性: string; 快捷: string | null; 不全: number | bigint | null; n: number | bigint };

export function 现数分组(筛: 客户行筛): Promise<分组行[]> {
  const q = 分组数SQL(筛);
  return 缓存分组数(q.sql, q.值, () => prisma.$queryRawUnsafe<分组行[]>(q.sql, ...q.值), 计数存活毫秒, 公海数依赖);
}

/** 默认各组（不含已隐藏）+ 被隐藏数（同一套筛选下开关打开多出来的） */
export async function 现数分组带隐(筛: 客户行筛): Promise<{ 默认: 分组行[]; 隐藏数: number }> {
  const q = 分组数含隐SQL(筛);
  const 行 = await 缓存分组数(q.sql, q.值, () => prisma.$queryRawUnsafe<(分组行 & { 隐: number | bigint | null })[]>(q.sql, ...q.值), 计数存活毫秒, 公海数依赖);
  const 默认 = 行.filter((r) => Number(r.隐 ?? 0) === 0).map(({ 属性, 快捷, 不全, n }) => ({ 属性, 快捷, 不全, n }));
  return { 默认, 隐藏数: 行.filter((r) => Number(r.隐 ?? 0) !== 0).reduce((a, r) => a + Number(r.n), 0) };
}
