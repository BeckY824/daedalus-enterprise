/** 搜索时看板只画有结果的列（12-16）：有已生效搜索词时丢掉总数为 0 的列（按列总数 数，不按已取出的卡数），顺序不变；没搜词一列不少 */
export function 搜索时显示的列<T extends { 数: number }>(列们: T[], 搜索词: string): T[] {
  return 搜索词.trim() ? 列们.filter((c) => c.数 > 0) : 列们;
}
