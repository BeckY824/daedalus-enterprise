"use client";

import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";

/** 开关行的说明：平时一行；放不下的给「细则」，点开看全文（字一个不改）。量不到宽度的环境按字数判 */
export function DescLine({ 文 }: { 文: string }) {
  const 框 = useRef<HTMLParagraphElement>(null);
  const [开, set开] = useState(false);
  const [长, set长] = useState(false);
  useLayoutEffect(() => {
    const el = 框.current;
    if (!el || 开) return;
    const 量 = () => set长(el.clientWidth ? el.scrollWidth > el.clientWidth + 1 : 文.length > 30);
    量();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(量);
    ro.observe(el);
    return () => ro.disconnect();
  }, [文, 开]);
  return (
    <div className="org-rule-desc">
      <p ref={框} className={`muted org-rule-say${开 ? " open" : ""}`}>{文}</p>
      {(长 || 开) && <button type="button" className="org-rule-more" aria-expanded={开} onClick={() => set开((v) => !v)}>{开 ? "收起" : "细则"}</button>}
    </div>
  );
}

/** 设置页听这个事件：按注册项 id 走到它那一段、滚到那一行并闪（SettingsView，和地址带 # 同一条路） */
export const 去设置事件 = "set-go-item";
export const goItem = (id: string) => window.dispatchEvent(new CustomEvent(去设置事件, { detail: id }));

/** 「功能开关」页上带明细设置的行：明细留在原来那段，行尾给个过去的链接 */
export function GoDetail({ 锚, tab }: { 锚: string; tab: string }) {
  return (
    <p className="org-rule-say org-rule-goline">
      <Link href={`?tab=${tab}#${锚}`} className="org-rule-go" onClick={(e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); goItem(锚); }}>去设置</Link>
    </p>
  );
}
