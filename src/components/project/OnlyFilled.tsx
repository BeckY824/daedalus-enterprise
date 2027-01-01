"use client";

import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "antd";
import { 空值符 } from "@/lib/empty-value";

/**
 * 只显已填项（12-07 用户）：项目资料卡默认只摆填了的行，没填的收在底部「展开没填的 N 项」（同客户资料）。
 * 常显（不管填没填）：
 *   - 节点点名要填的项（占位确认 写了 data-required）；
 *   - 身份项（负责人、创建人、所属客户，值都不会是「—」，也可显式挂 data-keep）；
 *   - 带操作入口的项（行里除了「—」还有别的字，例如「金额核实 → 标为待核」）。
 * 判空：行里去掉标签那一格，剩下的字恰好是「—」；展开后空值照旧写「—」。展开状态和客户资料一样只在本页记着。
 * 用 display: contents 的外层，不改卡里原有的布局；行由页面按 data-blank 藏（globals.css .proj-info-fill）。
 */
export function 行是空的(row: Element): boolean {
  if (row.hasAttribute("data-keep") || row.querySelector("[data-keep], [data-required]")) return false;
  const 值 = [...row.children].slice(1).map((c) => c.textContent ?? "").join("").trim();
  return 值 === 空值符 && !!row.querySelector("[data-empty]");
}

/** 行选择器：默认项目资料的 .proj-info-row；联系人卡传 .rec-contact-line（12-07 联系人也只显已填） */
export default function OnlyFilled({ children, 行选择器 = ".proj-info-row", 钮测试id = "proj-info-more" }: { children: ReactNode; 行选择器?: string; 钮测试id?: string }) {
  const 根 = useRef<HTMLDivElement>(null);
  const [全开, set全开] = useState(false);
  const [数, set数] = useState(0);
  // 每次渲染后重扫（数变了才 set，不会死循环）
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    const el = 根.current;
    if (!el) return;
    let n = 0;
    el.querySelectorAll<HTMLElement>(行选择器).forEach((row) => {
      const 空 = 行是空的(row);
      row.toggleAttribute("data-blank", 空);
      if (空) n++;
    });
    set数((o) => (o === n ? o : n));
  });
  return (
    <div ref={根} className="proj-info-fill" data-open={全开 ? "" : undefined}>
      {children}
      {数 > 0 && (
        <Button type="link" size="small" className="rec-sec-more" onClick={() => set全开(!全开)} aria-expanded={全开} data-testid={钮测试id}>
          {全开 ? "收起没填的" : `展开没填的 ${数} 项`}
        </Button>
      )}
    </div>
  );
}
