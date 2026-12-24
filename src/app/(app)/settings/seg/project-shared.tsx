"use client";

import { useSyncExternalStore } from "react";

import { type CSSProperties } from "react";
import { 企业版字典 } from "@/lib/project/stage-dict";

export type 字典项 = { id: string; name: string; active: boolean; 用的人: number; /** 系统用：有逻辑跟着走的项，写原因；只能改显示名、不能停用（合同状态 / 备货状态，4.1） */ 系统用?: string };
export type 存结果 = { ok: boolean; error?: string };
export type 结果<T extends 存结果 = 存结果> = Promise<T>;

/** 一张卡的忙和跑（父组件按卡分键，ProjectSettingsTab 里 卡()） */
export type 卡忙 = { 忙: boolean; 跑: (f: () => 结果, 成了?: string) => Promise<boolean>; 存: 存法 };
/** 保存键的「做」：成没成交给 SaveButton 显示在按钮里；弹窗等也要写了就地提示时传 成了 */
export type 存法 = <T extends 存结果>(f: () => 结果<T>, 成了?: string | ((r: T) => string | undefined)) => Promise<T | { ok: false; error: string }>;

export const 节点们 = 企业版字典.节点们;
export const 默认天数 = 企业版字典.默认超时天数;

/**
 * 后售培育（P-界面-63、M-节点-10）：不是单独的节点，是潜客培育的显示名，超时天数、必填都用潜客培育这一格。
 * 阶段标题后面说一句（节点那格只有 96px，写在格里会被省略号吃掉），管理员找得到后售培育的配置在哪
 */
export const 含后售注样: CSSProperties = { fontWeight: 400, marginInlineStart: 8 };
export const 含后售注 = <span className="muted" style={含后售注样} title="客户名下已有订单阶段或交付结清的项目时，潜客培育显示成后售培育，配置同这一格">· 潜客培育含后售培育</span>;

/**
 * 项目设置的几张卡分在几段里，忙按键在各段之间共用（持有上限、超时回收、节点推进、阶段存的是同一份组织规则，
 * 两段同时存后到的会盖掉先到的）
 */
let 忙表: Readonly<Record<string, number>> = {};
const 听着 = new Set<() => void>();
const 订阅忙 = (f: () => void) => { 听着.add(f); return () => { 听着.delete(f); }; };
const 记忙 = (键: string, d: 1 | -1) => { 忙表 = { ...忙表, [键]: Math.max(0, (忙表[键] ?? 0) + d) }; 听着.forEach((f) => f()); };
export function useSharedBusy() {
  return [useSyncExternalStore(订阅忙, () => 忙表, () => 忙表), 记忙] as const;
}
