/**
 * 一条 SQL 最多 999 个参数（SQLite）：大 IN、按客户拼的 OR、带 not 的 IN（Prisma 不会自动拆）过了就报 P2029，
 * orderBy 字段没 select 时 Prisma 自己拆批合并还会 panic。批量转让 / 撤销（一次上千位）一律先按段切再查再写。
 */
export function 分段<T>(xs: readonly T[], 每段 = 400): T[][] {
  const 出: T[][] = [];
  for (let i = 0; i < xs.length; i += 每段) 出.push(xs.slice(i, i + 每段));
  return 出;
}
