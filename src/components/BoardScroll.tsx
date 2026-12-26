"use client";

import { useEffect, useId, useRef, useState } from "react";
import { 读看板位置, 写看板位置, 刷新则清 } from "@/lib/board-more-keep";

/** 电脑、平板（和样式表的 768 断点一致）；手机靠手指滑，滑动条不摆、也不拖 */
const 宽屏 = () => window.matchMedia("(min-width: 768px)").matches;

/** 按在字上（要能选字，不当拖动） */
function 按在字上(t: Element, x: number, y: number): boolean {
  const 范围 = document.createRange();
  for (const n of t.childNodes) {
    if (n.nodeType !== Node.TEXT_NODE || !n.textContent?.trim()) continue;
    范围.selectNodeContents(n);
    for (const r of 范围.getClientRects()) if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
  }
  return false;
}

/** 按住看板空白处左右拖；拖过 4px 才算，松手那一下的点击吞掉 */
function 装拖动(el: HTMLElement): () => void {
  let 收: (() => void) | null = null;
  const 按下 = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.button !== 0 || !宽屏() || el.scrollWidth <= el.clientWidth + 1) return;
    const t = e.target as HTMLElement;
    if (t.closest(".pipe-card, a, button, input, textarea, select, label, [role=button], [role=link], [contenteditable]")) return;
    if (按在字上(t, e.clientX, e.clientY)) return;
    const x = e.clientX, 起 = el.scrollLeft;
    let 拖 = false;
    const 动 = (m: PointerEvent) => {
      if (!(m.buttons & 1)) return 放();
      const d = m.clientX - x;
      if (!拖 && Math.abs(d) < 4) return;
      拖 = true;
      el.setAttribute("data-panning", "");
      window.getSelection()?.removeAllRanges();
      el.scrollLeft = 起 - d;
    };
    const 放 = () => {
      收?.();
      if (!拖) return;
      const 吞 = (c: Event) => { c.stopPropagation(); c.preventDefault(); };
      window.addEventListener("click", 吞, { capture: true, once: true });
      setTimeout(() => window.removeEventListener("click", 吞, { capture: true }), 0);
    };
    收 = () => {
      收 = null;
      el.removeAttribute("data-panning");
      window.removeEventListener("pointermove", 动);
      window.removeEventListener("pointerup", 放);
      window.removeEventListener("pointercancel", 放);
    };
    window.addEventListener("pointermove", 动);
    window.addEventListener("pointerup", 放);
    window.addEventListener("pointercancel", 放);
  };
  el.addEventListener("pointerdown", 按下);
  return () => { 收?.(); el.removeEventListener("pointerdown", 按下); };
}

/**
 * 看板的左右滑动条（T-1177）：摆在列头上面、页面往下滚时钉在可见区顶上，代替看板最底下那根原生滚动条。
 * 放在看板框（.pipe）前面、同一层；没有横向溢出时整根不画。滑块长度 = 可见宽 / 总宽，和看板的 scrollLeft 双向同步。
 * 顺带给看板框装「按住空白处左右拖」
 */
export function BoardSlider({ 框, 列们 }: { 框: React.RefObject<HTMLDivElement | null>; 列们: unknown }) {
  const 号 = useId();
  const [态, set态] = useState<{ 左: number; 见: number; 总: number; id: string } | null>(null);
  const 拖 = useRef<{ x: number; 起: number; 比: number } | null>(null);
  useEffect(() => {
    const el = 框.current;
    if (!el) return;
    if (!el.id) el.setAttribute("id", `pipe${号}`);
    const 算 = () => {
      const 溢出 = el.scrollWidth > el.clientWidth + 1;
      el.toggleAttribute("data-pan", 溢出);
      set态(溢出 ? { 左: el.scrollLeft, 见: el.clientWidth, 总: el.scrollWidth, id: el.id } : null);
    };
    算();
    el.addEventListener("scroll", 算, { passive: true });
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(算);
    ro?.observe(el);
    for (const c of el.children) ro?.observe(c);
    const 卸拖 = 装拖动(el);
    return () => {
      el.removeEventListener("scroll", 算);
      ro?.disconnect();
      卸拖();
    };
  }, [框, 列们, 号]);
  if (!态) return null;
  const 按下 = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = 框.current;
    if (!el || e.button !== 0) return;
    e.preventDefault();
    const 轨 = e.currentTarget.getBoundingClientRect();
    const 比 = el.scrollWidth / 轨.width;
    const x = e.clientX - 轨.left, 块左 = el.scrollLeft / 比, 块宽 = el.clientWidth / 比;
    // 点在滑块外：滑块中心跳到点的位置，接着能拖
    if (x < 块左 || x > 块左 + 块宽) el.scrollTo({ left: (x - 块宽 / 2) * 比, behavior: "instant" });
    拖.current = { x: e.clientX, 起: el.scrollLeft, 比 };
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus({ preventScroll: true });
  };
  const 移动 = (e: React.PointerEvent) => {
    const el = 框.current, d = 拖.current;
    if (el && d) el.scrollTo({ left: d.起 + (e.clientX - d.x) * d.比, behavior: "instant" });
  };
  const 按键 = (e: React.KeyboardEvent) => {
    const el = 框.current;
    if (!el) return;
    const [一, 二] = el.children as unknown as HTMLElement[];
    const 步 = 二 ? 二.offsetLeft - 一.offsetLeft : 80;
    const 去 = e.key === "ArrowLeft" ? el.scrollLeft - 步 : e.key === "ArrowRight" ? el.scrollLeft + 步 : e.key === "Home" ? 0 : e.key === "End" ? el.scrollWidth : null;
    if (去 === null) return;
    e.preventDefault();
    el.scrollTo({ left: 去, behavior: "instant" });
  };
  const 放开 = () => { 拖.current = null; };
  return (
    <div className="pipe-slider" role="scrollbar" tabIndex={0} aria-label="看板左右滑动" aria-orientation="horizontal" aria-controls={态.id}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round((态.左 / (态.总 - 态.见)) * 100))}
      onPointerDown={按下} onPointerMove={移动} onPointerUp={放开} onPointerCancel={放开} onKeyDown={按键}>
      <div className="pipe-slider-track">
        <div className="pipe-slider-thumb" ref={(el) => {
          el?.style.setProperty("left", `${(态.左 / 态.总) * 100}%`);
          el?.style.setProperty("width", `${(态.见 / 态.总) * 100}%`);
        }} />
      </div>
    </div>
  );
}

/** 客户属性看板从详情回来，横向位置还在（项目看板的位置记忆在 ProjectsView） */
export function useBoardScrollKeep(框: React.RefObject<HTMLDivElement | null>, 框在: boolean) {
  useEffect(() => {
    const el = 框.current;
    if (!el) return;
    刷新则清();
    const 路 = () => `${location.pathname}#客户看板`;
    const 存 = 读看板位置(路(), location.search);
    if (存) el.scrollTo({ left: 存.x, behavior: "instant" });
    let 定时: ReturnType<typeof setTimeout> | undefined;
    const 记 = () => {
      clearTimeout(定时);
      定时 = setTimeout(() => 写看板位置(路(), location.search, { 多: {}, y: 0, x: Math.round(el.scrollLeft) }), 120);
    };
    el.addEventListener("scroll", 记, { passive: true });
    return () => {
      clearTimeout(定时);
      el.removeEventListener("scroll", 记);
    };
  }, [框, 框在]);
}
