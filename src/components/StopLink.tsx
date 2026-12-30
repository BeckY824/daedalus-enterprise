"use client";

/** 本来是链接、这会儿点不进去的那段字：灰字照显示，悬停 / 点一下说为什么（T-1765 复盘页多选） */
import type { ReactNode } from "react";
import { Popover } from "antd";

export const 不能点话 = "选了多位时不能点进去";

export function 停链({ 话 = 不能点话, children }: { 话?: string; children: ReactNode }) {
  return (
    <Popover content={话} trigger={["hover", "focus", "click"]}>
      <span className="muted nowrap" tabIndex={0} aria-description={话}>{children}</span>
    </Popover>
  );
}
