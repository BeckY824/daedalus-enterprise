/**
 * 带定位的链接（#project-price、?bj=、?askId=）落到那张卡：滚过去、亮一下（lib/flash.ts）。
 * 两个时机：卡画出来的时候看地址；卡已经在页上、又点了同一条通知（地址没变、组件不重挂）时靠 报链接 叫一声。
 */
import { useEffect, useRef } from "react";
import { 滚到并闪 } from "@/lib/flash";
import { 滚法 } from "@/lib/reduced-motion";

const 事件 = "dl:link-focus";
/** 点了一条站内链接（通知铃） */
export const 报链接 = (href: string) => window.dispatchEvent(new CustomEvent(事件, { detail: href }));

/** 卡上面的内容晚到会把它顶走：隔几拍再对齐一次（同 SettingsView）；人一动手就不抢了。返回停手 */
function 落到(id: string): () => void {
  const 块 = document.getElementById(id);
  if (!块) return () => {};
  块.querySelector<HTMLButtonElement>(":scope.is-closed > .proj-fold-btn")?.click();
  // 折叠壳的底色被里面的白卡盖住：滚到壳、亮里面的卡
  滚到并闪(块.querySelector<HTMLElement>(":scope > .ant-card") ?? 块, "start");
  const 们 = [400, 900, 1600].map((ms) => window.setTimeout(() => 块.scrollIntoView({ block: "start", behavior: 滚法() }), ms));
  const 手 = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  const 停 = () => {
    们.forEach(window.clearTimeout);
    手.forEach((n) => window.removeEventListener(n, 停, true));
  };
  手.forEach((n) => window.addEventListener(n, 停, true));
  return 停;
}

/** 这张卡认不认这条地址（认）；认的话先做 先做，再滚过去 */
export function useLinkFocus(落点: string, projectId: string, 认: (u: URL) => boolean, 先做?: (u: URL) => void): void {
  const 现 = useRef({ 认, 先做 });
  useEffect(() => { 现.current = { 认, 先做 }; });
  useEffect(() => {
    let 停 = () => {};
    let 等 = 0;
    const 去 = (u: URL) => {
      if (!现.current.认(u)) return;
      停();
      现.current.先做?.(u);
      停 = 落到(落点);
    };
    const 听 = (e: Event) => {
      const u = new URL((e as CustomEvent<string>).detail, window.location.href);
      // 去别页、别的项目页签的不理：那边的卡挂上时自己看地址
      const 这个 = new URLSearchParams(window.location.search).get("project") ?? projectId;
      if (u.pathname !== window.location.pathname || (u.searchParams.get("project") ?? 这个) !== projectId) return;
      window.clearTimeout(等);
      // 等通知抽屉开始收、地址换过去
      等 = window.setTimeout(() => 去(u), 60);
    };
    等 = window.setTimeout(() => 去(new URL(window.location.href)), 0);
    window.addEventListener(事件, 听);
    return () => {
      window.removeEventListener(事件, 听);
      window.clearTimeout(等);
      停();
    };
  }, [落点, projectId]);
}
