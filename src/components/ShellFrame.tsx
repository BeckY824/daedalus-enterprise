"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { theme } from "antd";
import { ANTD_CSS_VAR_KEY } from "@/lib/theme";

type 落点 = { 元: Element; 高: number } | null;

/** 往上找正在上下滚的那一格；找不到就是整页在滚 */
const 滚框 = (元: Element) => {
  for (let n = 元.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
    if (n.scrollHeight > n.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(n).overflowY)) return n;
  }
  return null;
};

/**
 * 跨 767px（手机横过来、窗口缩窄）后还停在原来看的那一段（T-1802）。
 * 两种宽度滚的不是同一个容器，换的那一刻旧容器的位置会被浏览器清掉，所以平时就记着：记正文里靠顶的那个元素，不记像素。
 */
function useLastSeen(窄: boolean) {
  const 正文 = useRef<HTMLElement>(null);
  const 记 = useRef<落点>(null);
  const 现窄 = useRef(窄);
  useEffect(() => {
    const 滚了 = (e: Event) => {
      const 主 = 正文.current;
      // 宽度已经跨过去、界面还没换：这时的滚动是浏览器夹出来的，不记
      if (!主 || window.matchMedia("(max-width: 767px)").matches !== 现窄.current) return;
      const 框 = e.target === document ? null : e.target as Element;
      // 弹窗里的、只横着滚的、小格子里的不算「看到哪」
      if (框 && (!主.contains(框) || 框.scrollHeight <= 框.clientHeight + 1 || 框.clientHeight < 200)) return;
      // 滚回开头记成 高=0。只认此刻带着落点滚的那一格：换宽度时旧容器被夹回 0 的事件来得晚，不能抹掉落点
      if ((框 ? 框.scrollTop : window.scrollY) < 1) {
        if (记.current && 滚框(记.current.元) === 框) 记.current = { 元: 记.current.元, 高: 0 };
        return;
      }
      const 主位 = 主.getBoundingClientRect(), 位 = 框?.getBoundingClientRect() ?? 主位;
      // 手机整页滚时顶栏盖着最上面那截，往下多取一点
      const x = 位.left + 位.width / 2, y = 框 ? 位.top + 8 : Math.max(主位.top, 0) + 64;
      let 元 = document.elementFromPoint(x, y);
      // 点落在空隙、内边距上取到的是整块容器，它永远「看得见」：高过半屏的往里取，先取盖着这一列的
      while (元 && 元.getBoundingClientRect().height > (框?.clientHeight ?? window.innerHeight) / 2) {
        const 下 = Array.from(元.children).filter((c) => c.getBoundingClientRect().bottom > y);
        const 子 = 下.find((c) => { const r = c.getBoundingClientRect(); return r.left <= x && r.right >= x; }) ?? 下[0];
        if (!子) break;
        元 = 子;
      }
      if (元 && 元 !== 主 && 主.contains(元)) 记.current = { 元, 高: 框 ? 8 : 64 };
    };
    document.addEventListener("scroll", 滚了, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", 滚了, { capture: true });
  }, []);
  useLayoutEffect(() => {
    if (现窄.current === 窄) return;
    现窄.current = 窄;
    const 点 = 记.current;
    if (!点) return;
    const 帧 = requestAnimationFrame(() => {
      let 元: Element | null = 点.元;
      // 这个宽度下收起来了的，退到还画着的那一层
      while (元 && !元.getClientRects().length) 元 = 元.parentElement;
      if (!元 || !正文.current?.contains(元) || 元 === 正文.current) return;
      const 框 = 滚框(元), 位 = 元.getBoundingClientRect();
      const 顶 = 框?.getBoundingClientRect().top ?? 0, 高 = 框?.clientHeight ?? window.innerHeight;
      // 停在开头的：浏览器会给那一格找回更早的位置，要拨回开头
      if (!点.高) { (框 ?? window).scrollTo({ top: 0, behavior: "instant" }); return; }
      // 浏览器自己留住了（还看得见）就不动
      if (位.bottom > 顶 && 位.top < 顶 + 高 * 0.8) return;
      (框 ?? window).scrollBy({ top: 位.top - 顶 - 点.高, behavior: "instant" });
    });
    return () => cancelAnimationFrame(帧);
  }, [窄]);
  return 正文;
}

/**
 * 外壳骨架：手机和电脑共用同一个 div 和同一个 main，跨 767px 只换类名和样式（T-1131）。
 *
 * 原来两种宽度各画一棵树、标签类型不同，窗口一缩或手机一横过来，正文就整块重挂：
 * 填了一半的内容、开着的弹窗全没了；手机首次打开也要白挂一遍。
 * 两边的正文必须留在树上同一个位置，所以 共用、前、main、后 这四格的次序不能按宽度变。
 *
 * - 共用：视图条、挑人框，跨宽度不关
 * - 前 / 后：正文前后那些（顶栏、左栏、名单、AI 面板、底栏）。带 key，跨宽度整块换，两种宽度的不会串
 */
export default function ShellFrame({ 窄, 类, 样式, 正文样式, 共用, 前, 后, children }: {
  窄: boolean; 类?: string; 样式?: CSSProperties; 正文样式?: CSSProperties; 共用?: ReactNode; 前?: ReactNode; 后?: ReactNode; children: ReactNode;
}) {
  const { hashId } = theme.useToken();
  const 正文 = useLastSeen(窄);
  // 手机那套沿用 antd Layout / Content 的类名（样式由同在壳里的 Header 注入），逐字对照见 tests/ent-shell-frame.ui.test.ts
  const 手机类 = (头: string, 己?: string) => [头, 己, hashId, ANTD_CSS_VAR_KEY].filter(Boolean).join(" ");
  const 键 = 窄 ? "窄" : "宽";
  return (
    <div className={窄 ? 手机类("ant-layout", 类) : 类} style={样式}>
      {共用}
      <Fragment key={`前-${键}`}>{前}</Fragment>
      {/* 自己就是 <main>，里外都不能再套一层：一个文档只能有一个 main，两个会让读屏和测试都认不出正文是哪块 */}
      <main key="正文" ref={正文} className={窄 ? 手机类("ant-layout-content", "app-content") : "main app-content"} style={正文样式}>{children}</main>
      <Fragment key={`后-${键}`}>{后}</Fragment>
    </div>
  );
}
