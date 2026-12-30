"use client";
import { createContext, useContext } from "react";
import { 带统计起算 } from "@/lib/enterprise/stats-start-pure";

/**
 * 渠道页的数按「数据核算起始时间」截了（T-0422）：点数字进去的名单要套同一个起算条件（地址栏 ss=1，项目列表、公海页都认），数 = 名单条数。
 * 服务端读一次、放进这个上下文，渠道页里所有链出去的地方（列表数字、抽屉、看板漏斗 / TOP5、差额说明）一律过 链起算()；没启用 = 原样
 */
export const 起算开Context = createContext(false);

/** 渠道页是否启用了起算日（提示文字用） */
export const useSinceOn = (): boolean => useContext(起算开Context);

/** 在站内链接上按需带 ss=1（已带过不重复） */
export function useSinceLink(): (href: string) => string {
  const 开 = useContext(起算开Context);
  return (href) => (!开 || !href || /[?&]ss=1(&|$)/.test(href) ? href : 带统计起算(href, true));
}

/** 服务端页面用的壳（Provider 是客户端对象，服务端不能直接点 .Provider） */
export function 起算开Provider({ 开, children }: { 开: boolean; children: React.ReactNode }) {
  return <起算开Context.Provider value={开}>{children}</起算开Context.Provider>;
}

/** 不走上下文、直接按开关给链接加 ss=1（渠道页主组件自己用，它自己就是 Provider 的位置） */
export const 链起算of = (开: boolean) => (href: string): string => (!开 || !href || /[?&]ss=1(&|$)/.test(href) ? href : 带统计起算(href, true));
