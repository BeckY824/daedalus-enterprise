"use client";

import { useCallback, useLayoutEffect, useRef, type KeyboardEvent, type ReactNode } from "react";

export type SegTabOption<V extends string> = { value: V; label: ReactNode; id?: string; controls?: string };

/**
 * 圆角滑块分段切换（12-07 用户：全站分段切换统一成这一种）。
 * 外槽胶囊 + 选中项一块白色胶囊滑块（transform 滑动，减弱动态时不动画），样式在 globals.css「圆角滑块分段切换」。
 * 和 antd Segmented 同一套外观（那边靠 CSS 覆盖）；这里给自己画的 role=tablist 按钮组用：键盘左右 / Home / End 切换，roving tabindex。
 */
export default function SegTabs<V extends string>({
  options, value, onChange, ariaLabel, className,
}: {
  options: readonly SegTabOption<V>[];
  value: V;
  onChange: (v: V) => void;
  ariaLabel: string;
  className?: string;
}) {
  const 槽 = useRef<HTMLDivElement>(null);
  const 块 = useRef<HTMLSpanElement>(null);
  /** 滑块的位置宽度直接写在元素上（量出来的像素，不走 React 样式） */
  const 量 = useCallback(() => {
    const on = 槽.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    const el = 块.current;
    if (!on || !el) return;
    el.style.width = `${on.offsetWidth}px`;
    el.style.transform = `translateX(${on.offsetLeft}px)`;
    el.dataset.ready = "1";
  }, []);
  useLayoutEffect(() => {
    量();
    const el = 槽.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(量);
    ro.observe(el);
    return () => ro.disconnect();
  }, [量, value, options]);
  const 键 = (e: KeyboardEvent) => {
    const i = options.findIndex((o) => o.value === value);
    let 到 = -1;
    if (e.key === "ArrowRight") 到 = (i + 1) % options.length;
    else if (e.key === "ArrowLeft") 到 = (i - 1 + options.length) % options.length;
    else if (e.key === "Home") 到 = 0;
    else if (e.key === "End") 到 = options.length - 1;
    if (到 < 0) return;
    e.preventDefault();
    onChange(options[到].value);
    requestAnimationFrame(() => 槽.current?.querySelectorAll<HTMLElement>('[role="tab"]')[到]?.focus());
  };
  return (
    <div ref={槽} className={`seg-pill${className ? ` ${className}` : ""}`} role="tablist" aria-label={ariaLabel} onKeyDown={键}>
      <span ref={块} className="seg-pill-thumb" aria-hidden />
      {options.map((o) => (
        <button key={o.value} type="button" role="tab" id={o.id} aria-controls={o.controls} aria-selected={o.value === value} tabIndex={o.value === value ? 0 : -1} className="seg-pill-i" onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}
