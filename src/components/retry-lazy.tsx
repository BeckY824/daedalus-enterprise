"use client";
/**
 * 用到才取的块，没取到（断网、刚换版）时就地写一句、能重试，不把错抛到页面级变成整页出错。
 * 重试 = 换一个新的 dynamic：旧的会一直记着那次失败（和 ResearchLazy、LazyChat 同理）。
 */
import { useState, type ComponentType, type ReactElement } from "react";

type 带重试<P> = ComponentType<P & { 重试?: () => void }>;

/** 取失败时顶上的那一块；用法：dynamic(() => import("./X").catch(() => 没取到("渠道"))) */
export function 没取到(叫: string): { default: () => ReactElement } {
  return { default: (function LoadFailed({ 重试 }: { 重试?: () => void }) {
    return <p className="muted" role="alert">{叫}没打开，重试还不行就先复制没存的字、再刷新页面 <button type="button" className="cli-link" onClick={重试}>重试</button></p>;
  }) as () => ReactElement };
}

export function 可重试<P extends object>(造: () => ComponentType<P>): ComponentType<P> {
  let 块 = 造() as 带重试<P>; // 取成了各处共用这一个
  return function RetryLazy(p: P) {
    const [当前, set当前] = useState(() => 块);
    const 重试 = () => { 块 = 造() as 带重试<P>; set当前(() => 块); };
    const 摆 = 当前;
    return <摆 {...p} 重试={重试} />;
  };
}
