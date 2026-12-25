"use client";

import { useState, type ReactNode } from "react";
import { useLockFocus } from "@rc-component/util";

/**
 * 气泡框（antd Popover）不带焦点圈，这里补上和 antd 弹窗同一套（useLockFocus）：开着时 Tab 只在框里转。
 * 前后两个空哨兵：浮层挂在页面末尾，最后一格再 Tab 会直接掉到 body（没有 focusin），先落到哨兵上才拉得回来。
 * 锁跟着调用方的「开」走：收起动画期间框里内容是冻住的，锁放在框里面会把焦点抢回去。
 */
export function useFocusLoop(开: boolean): (内容: ReactNode) => ReactNode {
  const [框, 记框] = useState<HTMLDivElement | null>(null);
  const [放过] = useLockFocus(开 && !!框, () => 框);
  return function 圈(内容: ReactNode) {
    return (
      <>
        <span tabIndex={0} />
        {/* 下拉、日期面板挂在框外：在组件树里是框的子节点，焦点过去要放过 */}
        <div ref={记框} onFocus={(e) => 放过(e.target)}>{内容}</div>
        <span tabIndex={0} />
      </>
    );
  };
}
