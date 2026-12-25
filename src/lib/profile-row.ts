/**
 * 客户页左栏「客户资料」（T-1107 返修）：手机单栏时默认收在一行后面。
 *   - 露出资料格：跳到里面某一格之前先展开那一行（和卡自己的收起钮），展开后还看不见就不算找到
 *   - 报 / 读资料缺项：项目区算出的缺项里落在这张卡上的几项，让收起那一行写「还差 N 项」
 */
import { useEffect, useSyncExternalStore } from "react";

export function 露出资料格(格: HTMLElement, 落: () => void, 看不见: () => void) {
  const 壳 = 格.closest<HTMLElement>(".proj-fold");
  const 行 = 壳?.previousElementSibling as HTMLElement | null | undefined;
  const 钮们 = [
    行?.matches('.cd-profile-row[aria-expanded="false"]') && 行.getClientRects().length ? 行 : null,
    壳?.querySelector<HTMLElement>(":scope.is-closed > .proj-fold-btn"),
  ].filter((x): x is HTMLElement => !!x);
  // 只读的格自己不带 tabindex，不补就接不住焦点（键盘、读屏的人停在原处）
  const 看 = () => {
    if (!格.getClientRects().length) return 看不见();
    if (!格.hasAttribute("tabindex")) 格.tabIndex = -1;
    落();
  };
  if (!钮们.length) return 看();
  for (const 钮 of 钮们) 钮.click();
  window.setTimeout(看, 60);
}

let 缺 = 0;
const 听们 = new Set<() => void>();
const 写 = (n: number) => {
  if (n === 缺) return;
  缺 = n;
  for (const 听 of 听们) 听();
};
const 订 = (听: () => void) => {
  听们.add(听);
  return () => { 听们.delete(听); };
};

export function useReport资料缺(n: number) {
  useEffect(() => {
    写(n);
    return () => 写(0);
  }, [n]);
}
export const useRead资料缺 = () => useSyncExternalStore(订, () => 缺, () => 0);
