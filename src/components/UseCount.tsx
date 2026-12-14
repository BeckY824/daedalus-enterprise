"use client";
import { useCallback, useEffect, useRef, type DetailsHTMLAttributes } from "react";
import { usePathname } from "next/navigation";
import { 记一次使用, 记页面打开, 盯露出 } from "@/lib/use-count-client";
import { 页面功能 } from "@/lib/enterprise/use-count-registry";

/** 挂上就记一次「看了某页签 / 卡」（1215A-15，lib/use-count-client.ts；不渲染任何东西） */
export function UseCountMount({ 功能 }: { 功能: string }) {
  useEffect(() => { 记一次使用(功能); }, [功能]);
  return null;
}

/** 服务端组件里的折叠块（<details>）：展开时记一次；其余属性原样透传 */
export function UseCountDetails({ 功能, onToggle, ...rest }: { 功能: string } & DetailsHTMLAttributes<HTMLDetailsElement>) {
  return <details {...rest} onToggle={(e) => { if ((e.currentTarget as HTMLDetailsElement).open) 记一次使用(功能); onToggle?.(e); }} />;
}

/**
 * 整页「打开」计数（15b-2）：挂在 (app)/layout 里一处，跟着地址变化记；后台标签 / 预热不记（等切回前台再记）。
 * 只传功能名；同一人同一页 30 分钟一次（lib/use-count-client.ts 记页面打开）
 */
export function PageOpenCount({ 人 }: { 人: string }) {
  const 路径 = usePathname();
  useEffect(() => {
    const 功能 = 页面功能(路径 ?? "");
    if (!功能) return;
    if (记页面打开(功能, 人) || document.visibilityState === "visible") return;
    const 回前台 = () => { if (document.visibilityState === "visible") { document.removeEventListener("visibilitychange", 回前台); 记页面打开(功能, 人); } };
    document.addEventListener("visibilitychange", 回前台);
    return () => document.removeEventListener("visibilitychange", 回前台);
  }, [路径, 人]);
  return null;
}

/** 露出约 1 秒才记一次（15b-4）：返回的函数挂到要盯的元素的 ref 上；元素没渲染（还在加载）就不记。预热 / 离屏 / 后台标签都不算 */
export function use露出计数(功能: string): (el: Element | null) => void {
  const 收 = useRef<(() => void) | null>(null);
  return useCallback((el: Element | null) => {
    收.current?.();
    收.current = el ? 盯露出(el, 功能) : null;
  }, [功能]);
}
