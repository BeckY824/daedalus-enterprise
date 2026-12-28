import { useEffect } from "react";
import { 滚到并闪 } from "@/lib/flash";

/** 从通知点过来（?focus=…）：那一行画出来后滚到眼前闪一下，闪完把 focus 去掉，刷新不重闪；没找到不动。
 *  不带依赖：人已经在这一页、再点一条通知也要认。晚一小拍是因为手机上先画表格、马上换成卡片，要闪看得见的那个 */
export function useFocusFlash(选: (值: string) => string | null): void {
  useEffect(() => {
    const 值 = new URLSearchParams(window.location.search).get("focus");
    const 选择 = 值 && 选(值);
    if (!选择) return;
    const t = window.setTimeout(() => {
      const el = [...document.querySelectorAll<HTMLElement>(选择)].find((e) => e.getClientRects().length > 0);
      if (!el) return;
      const p = new URLSearchParams(window.location.search);
      p.delete("focus");
      window.history.replaceState(null, "", `${window.location.pathname}${p.size ? `?${p}` : ""}`);
      滚到并闪(el);
    }, 60);
    return () => window.clearTimeout(t);
  });
}
