/**
 * 带定位的链接（#project-price、?card=、?bj=、?askId=）落到那张卡：滚过去、亮一下（lib/flash.ts）。
 * 两个时机：卡画出来的时候看地址；卡已经在页上、又点了同一条通知（地址没变、组件不重挂）时靠 报链接 叫一声。
 * 落完就把地址里指着这张卡的 card 和锚点去掉：后退、左栏切回来、刷新时卡会重挂，还留着就又把人拉回来（T-1570）。
 */
import { useEffect, useRef } from "react";
import { 展开外层, 滚到并闪 } from "@/lib/flash";
import { 滚法 } from "@/lib/reduced-motion";
import { 落点记号, 落点有效毫秒 } from "@/lib/link-focus-head";

const 事件 = "dl:link-focus";
/** 点了一条站内链接（通知铃） */
export const 报链接 = (href: string) => window.dispatchEvent(new CustomEvent(事件, { detail: href }));

/** 这条地址指着这张卡：锚点，或 ?card=（服务端跳转丢了锚点时只剩它） */
export const 指着 = (u: URL, 落点: string) => u.hash === `#${落点}` || u.searchParams.get("card") === 落点;

/** 进来那一路丢掉的锚点（link-focus-head 记下的）：是这个项目的就换成 ?card= 写回地址，只认一次 */
function 认领落点(projectId: string): void {
  try {
    const x = JSON.parse(window.sessionStorage.getItem(落点记号) ?? "null") as { c: string; p: string; t: number } | null;
    if (!x || x.p !== projectId) return;
    window.sessionStorage.removeItem(落点记号);
    if (Date.now() - x.t > 落点有效毫秒) return;
    const u = new URL(window.location.href);
    u.searchParams.set("card", x.c);
    window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
  } catch { /* 存储用不了：照地址栏原样 */ }
}

/** 价卡落过以后，缺汇率的币种换到这个参数里：空行照样摆着，但不再把人拉回来（T-1608） */
export const 落过的币 = "bjs";
const 价卡 = "project-price"; // 同 price-words.ts 建议价落点

/**
 * 落过了：地址里指着这张卡的 card 和锚点去掉，别的参数（project、tab、askId……）不动；价卡的 bj 换成 落过的币。
 * 第一个参数必须是 null：原样传 history.state 时 Next 不同步路由，左栏记的「回哪」和下一次 refresh 会把 card 写回来（同 GiveUpBanner）。
 */
function 去记号(落点: string): void {
  const u = new URL(window.location.href);
  const 币 = 落点 === 价卡 ? u.searchParams.get("bj") : null;
  if (!指着(u, 落点) && 币 === null) return;
  if (币 !== null) { u.searchParams.delete("bj"); if (币) u.searchParams.set(落过的币, 币); }
  if (u.searchParams.get("card") === 落点) u.searchParams.delete("card");
  if (u.hash === `#${落点}`) u.hash = "";
  window.history.replaceState(null, "", u.pathname + u.search + u.hash);
}

/**
 * 卡上面的内容晚到会把它顶走：隔几拍再对齐一次（同 SettingsView）；人一动手就不抢了。返回停手。
 * 记号等最后一拍对齐完、或人先动手时才去：同一张卡有两处在听，太早去后挂上的那处会落空。卡不在页上不算落过，记号留着等它。
 * 动手一直听到卡卸下：同页点消息时地址可能比最后一拍还晚才换上；离开这页总要先动手，那时一定去得掉，也赶在点链接跳走之前。
 */
function 落到(id: string): () => void {
  const 块 = document.getElementById(id);
  if (!块) return () => {};
  展开外层(块);
  // 折叠壳的底色被里面的白卡盖住：滚到壳、亮里面的卡
  滚到并闪(块.querySelector<HTMLElement>(":scope > .ant-card") ?? 块, "start");
  const 们 = [400, 900, 1600].map((ms, i, 全) => window.setTimeout(() => {
    块.scrollIntoView({ block: "start", behavior: 滚法() });
    if (i === 全.length - 1) 去记号(id);
  }, ms));
  const 手 = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  const 动手 = () => { 们.forEach(window.clearTimeout); 去记号(id); };
  手.forEach((n) => window.addEventListener(n, 动手, true));
  return () => {
    们.forEach(window.clearTimeout);
    手.forEach((n) => window.removeEventListener(n, 动手, true));
  };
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
    等 = window.setTimeout(() => { 认领落点(projectId); 去(new URL(window.location.href)); }, 0);
    window.addEventListener(事件, 听);
    return () => {
      window.removeEventListener(事件, 听);
      window.clearTimeout(等);
      停();
    };
  }, [落点, projectId]);
}
