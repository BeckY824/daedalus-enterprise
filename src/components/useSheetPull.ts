import type { PointerEvent as ReactPointerEvent, RefObject } from "react";

/** 手机上从底下浮起的那张卡：按住头一行往下拉，过了 80 就收起，不够就弹回原处；按在按钮上不算 */
export function useSheetPull(框: RefObject<HTMLElement | null>, 收起: () => void) {
  return function 按下(e: ReactPointerEvent<HTMLElement>) {
    const el = 框.current;
    if (!el || (e.target as HTMLElement).closest("button, a, input, textarea")) return;
    const 头 = e.currentTarget;
    const 起 = e.clientY;
    let 拉了 = 0;
    头.setPointerCapture(e.pointerId);
    const 动 = (m: PointerEvent) => {
      拉了 = Math.max(0, m.clientY - 起);
      el.style.translate = `0 ${拉了}px`;
    };
    const 停 = (u: PointerEvent) => {
      头.removeEventListener("pointermove", 动);
      头.removeEventListener("pointerup", 停);
      头.removeEventListener("pointercancel", 停);
      el.style.translate = "";
      if (u.type === "pointerup" && 拉了 > 80) 收起();
    };
    头.addEventListener("pointermove", 动);
    头.addEventListener("pointerup", 停);
    头.addEventListener("pointercancel", 停);
  };
}
