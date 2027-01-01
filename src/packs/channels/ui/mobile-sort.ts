"use client";

import { useState } from "react";
import type { SortOrder } from "antd/es/table/interface";
import type { 列 } from "@/components/DataList";
import { 列键 } from "@/components/DataListCards";
import { useNarrow } from "@/lib/roster";

/**
 * 渠道两张表是本地排序（sorter 是函数，antd 自己记着）。手机出卡片、没有表头：
 * 手机宽把这些列换成 sorter: true，排到哪一列记在这里、行在这里排好再交给 DataList；电脑宽原样不动
 */
export function useMobileSort<T>(列们: 列<T>[], 行: T[]) {
  const 手机 = useNarrow("(max-width: 767px)");
  const [排, set排] = useState<{ 键: string; 序: SortOrder } | null>(null);
  if (!手机) return { 列: 列们, 行, 排序: undefined };
  const 现 = 排 ? 列们.find((c) => 列键(c) === 排.键) : undefined;
  const 比 = typeof 现?.sorter === "function" ? 现.sorter : undefined;
  return {
    列: 列们.map((c) => (typeof c.sorter === "function" ? { ...c, sorter: true as const, sortOrder: 排?.键 === 列键(c) ? 排.序 : null } : c)),
    行: 比 && 排?.序 ? [...行].sort((a, b) => (排.序 === "ascend" ? 比(a, b) : 比(b, a))) : 行,
    排序: (键: string, 序: SortOrder) => set排(序 ? { 键, 序 } : null),
  };
}

/** 768–1199 默认不摆的次要列（子渠道表、主渠道表的键）：收进「列」里要看再勾（T-1096） */
const 次要列 = new Set(["attr", "属性", "市场合格率", "当前投入", "余额", "产出比"]);
export function useMobile收次要() {
  const 窄 = useNarrow("(min-width: 768px) and (max-width: 1199px)");
  const 收次要 = <C extends { key?: unknown }>(列们: C[]) => (窄 ? 列们.map((c) => (次要列.has(String(c.key)) ? { ...c, 默认: false } : c)) : 列们);
  return { 窄, 收次要 };
}
