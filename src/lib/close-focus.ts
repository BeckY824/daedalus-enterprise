"use client";
/**
 * 面板、弹框关掉要等动画走完（约半秒）才把焦点还给开它的那一格。这半秒里人已经点了或聚焦了别处，
 * 还回去会把刚点开的下拉收掉、让正在打的字落进别的格（T-1248）。
 * 用法：类 挂到 rootClassName；可还 给 focusable.focusTriggerAfterClose，自己写的 .focus() 也先看它。
 */
import { useId, useLayoutEffect, useRef, useState } from "react";

export function useCloseFocus(开着: boolean) {
  const 类 = `cf-${useId().replace(/\W/g, "")}`;
  const [挪了, set挪了] = useState(false);
  const 开过 = useRef(false);
  if (开着 && 挪了) set挪了(false);
  useLayoutEffect(() => {
    if (开着) { 开过.current = true; return; }
    if (!开过.current) return;
    // 正在关的这一层里面不算「别处」（遮罩算）
    const 看 = (e: Event) => {
      if (e.target instanceof Element && !e.target.closest(`.${类} .ant-drawer-content-wrapper, .${类} .ant-modal`)) set挪了(true);
    };
    document.addEventListener("pointerdown", 看, true);
    document.addEventListener("focusin", 看, true);
    return () => {
      document.removeEventListener("pointerdown", 看, true);
      document.removeEventListener("focusin", 看, true);
    };
  }, [开着, 类]);
  return { 类, 可还: !挪了 };
}
