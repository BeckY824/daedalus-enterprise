/**
 * SQLite 单条 SQL 参数上限 999：id 数组可能过千（一个人名下的全部客户 / 项目）的 in / notIn 查询，
 * 用这个切成每段 500 再分别查。Prisma 对「纯 in」会自己拆批，但带 not / notIn 这类否定条件时拆不了，直接报
 * 「Query parameter limit exceeded」，所以带否定的、或不确定的一律先分段。
 */
export const SQL分段大小 = 500;

export const 分段 = <T,>(xs: readonly T[], n = SQL分段大小): T[][] => {
  const 出: T[][] = [];
  for (let i = 0; i < xs.length; i += n) 出.push(xs.slice(i, i + n));
  return 出;
};

/** 对每一段跑一次、结果拼起来（findMany 用）；空数组不跑 */
export async function 分段查<T, R>(xs: readonly T[], 查: (段: T[]) => Promise<R[]>): Promise<R[]> {
  const 出: R[] = [];
  for (const 段 of 分段(xs)) 出.push(...(await 查(段)));
  return 出;
}
