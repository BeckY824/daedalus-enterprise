/**
 * 列表上方的筛选条返回时先折两行、量完宽又收成一行（T-1776）：浏览器的「滚动跟随」会跟着上方高矮挪页面，滚到位之后才收的话就偏掉这一行高。
 * 滚回期间关掉跟随，到位后再留 跟随晚开毫秒 给上方收齐
 */
export const 跟随晚开毫秒 = 1000;
let 晚开: ReturnType<typeof setTimeout> | undefined;
export function 停跟随(): () => void {
  const 根 = document.documentElement;
  if (!根) return () => {};
  clearTimeout(晚开);
  根.style.setProperty("overflow-anchor", "none");
  return () => {
    clearTimeout(晚开);
    晚开 = setTimeout(() => 根.style.removeProperty("overflow-anchor"), 跟随晚开毫秒);
  };
}
