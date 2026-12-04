"use client";

import { useEffect, useState } from "react";
import { 复制上一条of } from "@/components/FollowMeaningLine";

/**
 * 状态条「和同客户上一条一字不差（复制），不算」用（E-843：状态条与保存后固化逐字一致）：
 * 框打开 / 换客户时问服务端一次同客户上一条（口径同保存时 记重复标记），之后每次输入只在本地比，不再请求。
 * 要 = false（关着、改已有的一条、没挑客户）不问也不判。返回「这条是不是复制」，没取到 = false（和以前一样，以服务端保存为准）
 */
export function useSameCustomerCopy(读: (客户: string) => Promise<unknown>, 客户: string | null | undefined, 内容: string | null | undefined, 要: boolean = true): boolean {
  // 读 = 调用方自己页面已经 import 的那个服务端动作（读同客户上一条 / 读客户上一条）：本文件不 import 动作，各页的测试替身不用再认多一个路径
  const 问谁 = 要 && 客户 ? 客户 : null;
  const [上一条, set上一条] = useState<{ 客户: string; 内容: string | null } | null>(null);
  useEffect(() => {
    if (!问谁) return;
    let 作废 = false;
    void 读(问谁).then((v) => { const r = v as { ok?: boolean; 上一条?: string | null } | undefined; if (!作废 && r?.ok === true) set上一条({ 客户: 问谁, 内容: r.上一条 ?? null }); }).catch(() => {});
    return () => { 作废 = true; };
  }, [问谁]); // eslint-disable-line react-hooks/exhaustive-deps -- 读 是模块级动作，不随渲染变
  return !!问谁 && 上一条?.客户 === 问谁 && 复制上一条of(内容, 上一条.内容);
}
