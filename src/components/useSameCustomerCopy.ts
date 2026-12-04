"use client";

import { useEffect, useState } from "react";
import { 读同客户上一条 } from "@/app/(app)/customers/[id]/actions";
import { 复制上一条of } from "@/components/FollowMeaningLine";

/**
 * 状态条「和同客户上一条一字不差（复制），不算」用（E-843：状态条与保存后固化逐字一致）：
 * 框打开 / 换客户时问服务端一次同客户上一条（口径同保存时 记重复标记），之后每次输入只在本地比，不再请求。
 * 要 = false（关着、改已有的一条、没挑客户）不问也不判。返回「这条是不是复制」，没取到 = false（和以前一样，以服务端保存为准）
 */
export function useSameCustomerCopy(客户: string | null | undefined, 内容: string | null | undefined, 要: boolean = true): boolean {
  const 问谁 = 要 && 客户 ? 客户 : null;
  const [上一条, set上一条] = useState<{ 客户: string; 内容: string | null } | null>(null);
  useEffect(() => {
    if (!问谁) return;
    let 作废 = false;
    void 读同客户上一条(问谁).then((r) => { if (!作废 && r?.ok === true) set上一条({ 客户: 问谁, 内容: r.上一条 }); }).catch(() => {});
    return () => { 作废 = true; };
  }, [问谁]);
  return !!问谁 && 上一条?.客户 === 问谁 && 复制上一条of(内容, 上一条.内容);
}
