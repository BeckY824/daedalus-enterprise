"use client";

import { useEffect, useState } from "react";

/** 输入停下多久再问服务端（毫秒）：每敲一个字不请求 */
export const 复制防抖毫秒 = 600;

/**
 * 状态条「和同客户上一条一字不差（复制），不算」用（E-843：状态条与保存后固化逐字一致）：
 * 服务端不把上一条原文发给前端（原文受沟通可见收窄约束），动作收「客户 + 当前内容」只回布尔（口径同保存时 记重复标记）。
 * 这里在输入停下约 600ms 后问一次；内容为空不问；换客户 / 关框（要 = false）时先清掉旧结果，免得旧结论挂在新内容上；
 * 没取到 = false（和以前一样，以服务端保存为准）。读 = 调用方页面已经 import 的那个服务端动作（本文件不 import 动作，各页测试替身不用再认多一个路径）
 */
export function useSameCustomerCopy(读: (客户: string, 内容: string) => Promise<unknown>, 客户: string | null | undefined, 内容: string | null | undefined, 要: boolean = true): boolean {
  const 问谁 = 要 && 客户 ? 客户 : null;
  const 本 = (内容 ?? "").trim();
  const [结果, set结果] = useState<{ 客户: string; 内容: string; 复制: boolean } | null>(null);
  // 换客户 / 关框 / 重开框：旧结果先清（清在收尾里，下一轮重新问）
  useEffect(() => () => { set结果(null); }, [问谁]);
  useEffect(() => {
    if (!问谁 || !本) return;
    let 作废 = false;
    const t = setTimeout(() => {
      void 读(问谁, 本).then((v) => { const r = v as { ok?: boolean; 复制?: boolean } | undefined; if (!作废 && r?.ok === true) set结果({ 客户: 问谁, 内容: 本, 复制: r.复制 === true }); }).catch(() => {});
    }, 复制防抖毫秒);
    return () => { 作废 = true; clearTimeout(t); };
  }, [问谁, 本]); // eslint-disable-line react-hooks/exhaustive-deps -- 读 是模块级动作，不随渲染变
  // 只认「问的就是现在这个客户、这段内容」的结果：内容一改旧结论立刻失效，等下一次问回来
  return !!问谁 && !!本 && 结果?.客户 === 问谁 && 结果.内容 === 本 && 结果.复制;
}
