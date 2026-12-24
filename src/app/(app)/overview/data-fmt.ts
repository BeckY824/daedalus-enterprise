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

/** 线索瀑布图例：单行高度、窄卡片里最多折几行（图例项 8 个，窄了会折行）、图例与绘图区之间至少留的间距 */
export const 瀑布图例行高 = 20;
export const 瀑布图例最多行 = 3;
export const 瀑布图例间距 = 24;
/** 线索瀑布 grid.top：按图例最多折行算，保证不压字 */
export const 瀑布网格顶 = 瀑布图例行高 * 瀑布图例最多行 + 瀑布图例间距;
/** 瀑布每一段最小柱长（px）：小值（几个、1 个）也看得见，0 不画 */
export const 瀑布最小柱 = 6;
