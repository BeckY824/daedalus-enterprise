/**
 * SQLite 一句 SQL 的参数个数有上限（999），Prisma 的 `in: [...]` / `notIn: [...]` 每个值占一个参数；
 * 带否定条件、嵌套过滤的 where Prisma 不会自己拆批，数组一长就报 P2029、整页打不开（11-03 B2-3、F-057）。
 * 这里是全库唯一的分段工具：id / 键数组过百级就走它，别再手写 `slice(i, i + 500)`（tests/sql-chunk-guard.test.ts 守着）。
 *
 * - 分段查：每 500 个一段依次查，结果按段顺序拼起来（每段内的顺序由调用方的 orderBy 管；要全局有序传 保序 或自己再排一遍）。
 * - 分段写：每 500 个一段依次 updateMany / deleteMany，把每段的 count 加起来。
 * - 空数组一句都不发。
 * 一段一段依次跑、不并发：写在事务里时同一连接本来就不能并发，读也不去抢连接。
 */

/** 一段多少个：留足余量给 where 里别的条件，也在 999 以内 */
export const SQL_每段 = 500;

/** 把数组切成每段 size 个（默认 500），空数组返回 [] */
export function 分片<T>(xs: readonly T[], size: number = SQL_每段): T[][] {
  if (!Number.isInteger(size) || size < 1 || size > 999) throw new Error(`分片：每段大小要是 1 到 999 的整数，收到 ${size}`);
  const 出: T[][] = [];
  for (let i = 0; i < xs.length; i += size) 出.push(xs.slice(i, i + size));
  return 出;
}

/**
 * 分段查：每段调一次 查(段)，把各段结果拼成一个数组。
 * 保序：给一个「行 → 它在 ids 里对应的键」，结果按 ids 的原顺序重排（同键的行保持各段内原顺序；键不在 ids 里的排到最后）
 */
export async function 分段查<K, T>(ids: readonly K[], 查: (段: K[]) => Promise<T[]>, 选项?: { 每段?: number; 保序?: (行: T) => K }): Promise<T[]> {
  const 出: T[] = [];
  for (const 段 of 分片(ids, 选项?.每段)) for (const 行 of await 查(段)) 出.push(行);
  const 键 = 选项?.保序;
  if (!键) return 出;
  const 位 = new Map<K, number>();
  ids.forEach((id, i) => { if (!位.has(id)) 位.set(id, i); });
  const 末 = ids.length;
  return 出.map((行, i) => ({ 行, i, 序: 位.get(键(行)) ?? 末 })).sort((a, b) => a.序 - b.序 || a.i - b.i).map((x) => x.行);
}

/** 分段写：每段调一次 写(段)（updateMany / deleteMany，返回 { count }），count 加总 */
export async function 分段写<K>(ids: readonly K[], 写: (段: K[]) => Promise<{ count: number }>, 选项?: { 每段?: number }): Promise<{ count: number }> {
  let count = 0;
  for (const 段 of 分片(ids, 选项?.每段)) count += (await 写(段)).count;
  return { count };
}
