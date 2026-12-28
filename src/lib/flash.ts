/**
 * 「跳到某一条」的落点统一闪一下（T-1094）：提醒、X³ 引用、待办、看板、通知链接，和从详情回列表时刚看过的那一行，都走这里，别处不另写一份。
 * 样子在 app/styles/25-list-feel.css（淡底 1.2 秒退回自己的底色；开了「减弱动态」只留底色、不渐变）。
 * 挂 data-flash 属性、不挂类名：React 重画换 className 时不会把它冲掉。
 */
import { 滚法 } from "@/lib/reduced-motion";

export const 闪毫秒 = 1200;
const 计时 = new WeakMap<Element, number>();

export function 闪一下(el: HTMLElement | null | undefined): void {
  if (!el) return;
  window.clearTimeout(计时.get(el));
  // 正亮着又跳过来：摘掉、强制重排再挂上，动画从头放
  el.removeAttribute("data-flash");
  void el.offsetWidth;
  el.setAttribute("data-flash", "");
  计时.set(el, window.setTimeout(() => el.removeAttribute("data-flash"), 闪毫秒));
}

/** 滚到眼前再闪一下；减弱动态时直接跳过去不滑。可直接当 ref 用 */
export function 滚到并闪(el: HTMLElement | null | undefined, 位: ScrollLogicalPosition = "center"): void {
  if (!el) return;
  el.scrollIntoView({ block: 位, behavior: 滚法() });
  闪一下(el);
}

/** 落点在收着的折叠壳里（或自己就是）：由外到内都展开。返回展开过没有 */
export function 展开外层(el: HTMLElement): boolean {
  const 壳们: HTMLElement[] = [];
  for (let x = el.closest<HTMLElement>(".proj-fold.is-closed"); x; x = x.parentElement?.closest<HTMLElement>(".proj-fold.is-closed") ?? null) 壳们.unshift(x);
  壳们.forEach((x) => x.querySelector<HTMLButtonElement>(":scope > .proj-fold-btn")?.click());
  return 壳们.length > 0;
}

/** 先展开外层再滚过去；展开有动画，放完再滚一次才落得准 */
export function 展开并滚(el: HTMLElement, 位: ScrollLogicalPosition): void {
  const 滚 = () => el.scrollIntoView?.({ block: 位, behavior: 滚法() });
  if (展开外层(el)) window.setTimeout(滚, 350);
  滚();
}

export const 行选 = (id: string) => {
  const v = CSS.escape(id);
  return `tr[data-row-key="${v}"], .dl-card[data-row-key="${v}"], [data-card-id="${v}"]`;
};
let 停上一次: (() => void) | undefined;

/**
 * 等列表里某一行画出来再闪（不滚动：滚动位置由 ListMemory 还原）。ids 按先后认，第一个对得上的那行闪。
 * 出现后晚一小拍再取一次：手机上先画表格、马上换成卡片，要闪看得见的那个。最长等 8 秒
 */
export function 等到就闪(ids: readonly (string | null | undefined)[], 最长 = 8000): void {
  停上一次?.();
  const 们 = ids.filter((x): x is string => !!x);
  if (!们.length) return;
  const 找 = () => {
    for (const id of 们) {
      const 中 = [...document.querySelectorAll<HTMLElement>(行选(id))].filter((e) => e.getClientRects().length > 0);
      if (中.length) return 中;
    }
    return null;
  };
  let 稍后: number | undefined;
  const 看 = new MutationObserver(() => 试());
  const 停 = () => {
    看.disconnect();
    window.clearTimeout(稍后);
    window.clearTimeout(到点);
  };
  const 试 = () => {
    if (稍后 !== undefined || !找()) return;
    稍后 = window.setTimeout(() => {
      稍后 = undefined;
      const 中 = 找();
      if (!中) return;
      停();
      中.forEach(闪一下);
    }, 60);
  };
  const 到点 = window.setTimeout(停, 最长);
  停上一次 = 停;
  看.observe(document.body, { childList: true, subtree: true });
  试();
}
