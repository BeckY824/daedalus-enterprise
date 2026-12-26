"use client";
import type { ComponentProps } from "react";
import ResetFilters from "@/components/ResetFilters";
import CustomerQuickChips from "./CustomerQuickChips";
import { 只看星标钮 as StarOnly } from "./CustomerStarColumn";

/** 手机筛选面板里、几个下拉之后的那几颗：只看星标、重置、常用筛选（从 CustomersView 拆出） */
export default function CustomerSheetExtras({ 星, 换星, 筛了, 重置, 常用, 能存 }: {
  星: boolean; 换星: (开: boolean) => void; 筛了: boolean; 重置: () => void;
  常用: false | Omit<ComponentProps<typeof CustomerQuickChips>, "存">; 能存: boolean;
}) {
  return (
    <>
      <StarOnly 开={星} 换={换星} />
      <ResetFilters 显示={筛了} onClick={重置} />
      {常用 && <CustomerQuickChips {...常用} />}
      {常用 && 能存 ? <CustomerQuickChips 存 {...常用} /> : null}
    </>
  );
}
