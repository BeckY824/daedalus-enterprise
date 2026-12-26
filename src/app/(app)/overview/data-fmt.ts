/**
 * 复盘「数据」页的显示小件（纯函数 / 常量，不碰库、不碰取数；UI-1208f D4）。
 */

/** 个数一律带千分位（T-1108：图上 8678、旁边漏斗 21,587，同页两种写法） */
export const 千分 = (n: number) => n.toLocaleString("zh-CN");

/** 占比字：一位小数，总数 0 时写「—」 */
export function 占比字(n: number, 总: number): string {
  if (!(总 > 0)) return "—";
  return `${((n / 总) * 100).toFixed(1)}%`;
}
