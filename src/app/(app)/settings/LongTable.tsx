"use client";

import { useCallback, type ReactNode } from "react";

/** 设置里的长表格（T-1091 丙3-1，合并台账、导入记录、回收站共用）：每页 50，筛选条吸顶、表头贴在它下面。样式在 settings-frame.css 的 .lt */
export const 每页 = 50;

export function LongTable({ 条, 表前, children }: { 条: ReactNode; /** 筛选条和表之间、不跟着吸顶的那几行 */ 表前?: ReactNode; children: ReactNode }) {
  // 筛选条窄了会折行，表头要贴在它下缘：量出实际高给 CSS 用
  const 量 = useCallback((条框: HTMLDivElement | null) => {
    if (!条框) return;
    const 看 = new ResizeObserver(() => 条框.parentElement?.style.setProperty("--lt-bar", `${条框.offsetHeight}px`));
    看.observe(条框);
    return () => 看.disconnect();
  }, []);
  return (
    <div className="lt">
      <div ref={量} className="ml-bar lt-bar">{条}</div>
      {表前}
      {children}
    </div>
  );
}
