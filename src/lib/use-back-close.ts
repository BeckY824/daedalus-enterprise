"use client";

/**
 * 弹层开着时，手机的返回只关弹层、不退页（T-1119）：打开时在历史里垫一条同地址的记号，返回退掉的是它。
 * 用别的办法关掉时自己把记号退回去，之后要做的事（跳页）等退完再做，历史里不多留一步。
 * 这一下 popstate 在捕获阶段截住：地址没变，Next 路由和列表记忆（lib/list-return.ts 的「后退」）都不该知道。
 * window 上的监听按挂上的先后叫（捕获阶段也不插队），所以模块一加载就先占位，弹层开着时再认领：赶在路由和列表记忆前面。
 */
import { useEffect, useRef } from "react";

let 认领: ((e: PopStateEvent) => void) | null = null;
if (typeof window !== "undefined") window.addEventListener("popstate", (e) => 认领?.(e), true);

export function useBackClose(关: () => void) {
  const 现关 = useRef(关);
  useEffect(() => { 现关.current = 关; });
  const 记号 = useRef<{ 之后?: () => void; 停: () => void } | null>(null);
  useEffect(() => () => 记号.current?.停(), []);
  return {
    记() {
      if (记号.current) return;
      const 地址 = window.location.href;
      const 听 = (e: PopStateEvent) => {
        const 之后 = 记号.current?.之后;
        记号.current?.停();
        现关.current();
        // 开着的工夫地址换过了：这一下是真的退页，照常放行
        if (window.location.href === 地址) e.stopImmediatePropagation();
        之后?.();
      };
      记号.current = { 停: () => { if (认领 === 听) 认领 = null; 记号.current = null; } };
      认领 = 听;
      // 带着原来的 state（Next 的 __NA 在里面）：没有它，路由收到这条会整页重载
      window.history.pushState({ ...window.history.state, 弹层: true }, "");
    },
    撤(之后?: () => void) {
      if (!记号.current) return void 之后?.();
      记号.current.之后 = 之后;
      window.history.back();
    },
  };
}
