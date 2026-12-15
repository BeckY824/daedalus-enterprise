"use client";
import { useEffect } from "react";

/**
 * 手机（< 768 宽）列表页：右下角 AI 浮标（.ai-fab）此刻正压在某个可点的东西上（行内按钮、翻页、输入框）时，
 * 给 <html> 挂 data-fab-edge，样式（13-ai-float-cd.css）把浮标滑到屏边只露一小条；挪开了就回原位。
 * 滚动、改尺寸、页面内容变了都重量（隔 120ms 合并一次，不在每一帧里查 DOM）。
 * 量的是浮标「原位」的矩形（offsetLeft / offsetTop 不含 translate，所以滑到边上不会量成「已经让开」而来回跳）。
 * 桌面（≥ 768）、没有浮标的页不动。
 */
const 可点 = "a[href], button, input, textarea, select, [role=button], [role=menuitem], .ant-pagination-item, .ant-checkbox-wrapper";

export function 浮标压着可点的(球: HTMLElement): boolean {
  const L = 球.offsetLeft, T = 球.offsetTop, R = L + 球.offsetWidth, B = T + 球.offsetHeight;
  for (const e of document.querySelectorAll<HTMLElement>(可点)) {
    if (e === 球 || 球.contains(e) || e.closest(".dock, .m-bottom-nav, .ant-modal-root, .ant-drawer")) continue;
    const r = e.getBoundingClientRect();
    const x1 = Math.max(r.left, L), x2 = Math.min(r.right, R), y1 = Math.max(r.top, T), y2 = Math.min(r.bottom, B);
    if (x2 - x1 <= 0.5 || y2 - y1 <= 0.5) continue;
    const 点 = document.elementFromPoint((x1 + x2) / 2, (y1 + y2) / 2);
    // 点到的是浮标自己 = 它正盖在这个东西上面；点到的是这个东西 = 浮标已经滑开了、原位底下还是它
    if (点 && (点 === e || e.contains(点) || 点.contains(e) || 球.contains(点))) return true;
  }
  return false;
}

export function useFabAvoid() {
  useEffect(() => {
    const root = document.documentElement;
    let 定时: ReturnType<typeof setTimeout> | null = null;
    const 量 = () => {
      定时 = null;
      const 球 = document.querySelector<HTMLElement>(".ai-fab");
      if (window.innerWidth >= 768 || !球 || root.style.getPropertyValue("--kb-lift")) return void root.removeAttribute("data-fab-edge");
      if (浮标压着可点的(球)) root.setAttribute("data-fab-edge", "");
      else root.removeAttribute("data-fab-edge");
    };
    const 排 = () => { if (定时 == null) 定时 = setTimeout(量, 120); };
    排();
    window.addEventListener("scroll", 排, { capture: true, passive: true });
    window.addEventListener("resize", 排);
    const 监 = new MutationObserver(排);
    监.observe(document.body, { childList: true, subtree: true });
    // 内容没增减、只是排版挪了位（字体加载完、图片撑开、折叠展开）：量正文高度的变化
    const 尺 = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(排);
    尺?.observe(document.body);
    return () => {
      window.removeEventListener("scroll", 排, { capture: true });
      window.removeEventListener("resize", 排);
      监.disconnect();
      尺?.disconnect();
      if (定时 != null) clearTimeout(定时);
      root.removeAttribute("data-fab-edge");
    };
  }, []);
}
