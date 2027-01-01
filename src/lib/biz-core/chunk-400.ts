/** in 数组分段查（每段 400，T-1798）；和 lib/sql-chunk 的同名函数参数不同 */


export const 分批 = <T,>(xs: readonly T[], n = 500): T[][] => {
  const 出: T[][] = [];
  for (let i = 0; i < xs.length; i += n) 出.push(xs.slice(i, i + n));
  return 出;
};

/** SQLite 一句最多 999 个变量（Prisma 超了抛 P2029）：`in: <随条数增长的数组>` 一律分段查，每段不超过这个数，留余量给同句里别的条件 */
export const 分段上限 = 400;

/** 分段查：按 分段上限（默认）切开逐段查、结果拼起来；空数组不查库。顺序执行，不一下占满连接 */
export async function 分段查<T, R>(xs: readonly T[], 查: (段: T[]) => Promise<R[]>, n = 分段上限): Promise<R[]> {
  const 出: R[] = [];
  for (const 段 of 分批(xs, n)) 出.push(...(await 查(段)));
  return 出;
}
