"use client";
/**
 * 设置里「改了还没存」的登记（原型 st.dirty）：各页签登记自己有几项没存，设置浮层关之前问一句。
 * 模块级的一张表就够：同一时刻只开一个设置浮层；页签卸了自动注销。
 */
import { useEffect, useRef } from "react";
import type { 做的结果 } from "@/lib/confirm-result";

/** 设置页浮条能替这一块做的两件事：存（回 ok:false = 没存上，草稿留着、仍计数）、放弃（草稿退回现值） */
export type 草稿动作 = { 名: string; 存: () => 做的结果 | Promise<做的结果>; 弃: () => void };

const 表 = new Map<string, number>();
/** 保存前要弹确认框 / 看影响的块：浮条不替它存，只计数、带人过去 */
const 单独表 = new Set<string>();
/** 接了浮条的块：key → 取最新一版动作（闭包随每次渲染换） */
const 动作表 = new Map<string, () => 草稿动作>();
const 听者 = new Set<() => void>();
const 通知 = () => 听者.forEach((f) => f());

/** 没存数变了就叫一声（设置页据此挂 / 摘 beforeunload）；返回取消订阅 */
export function 订阅没存(f: () => void): () => void {
  听者.add(f);
  return () => void 听者.delete(f);
}

/** 现在一共有几项没存 */
export function 没存数(): number {
  let n = 0;
  for (const v of 表.values()) n += v;
  return n;
}

/** 浮条能存的有几处（没接浮条的块还用自己的键，不算在内） */
export function 可存数(): number {
  let n = 0;
  for (const [k, v] of 表) if (动作表.has(k)) n += v;
  return n;
}

/** 要在卡上单独保存的有几处 */
export function 单独数(): number {
  let n = 0;
  for (const [k, v] of 表) if (单独表.has(k)) n += v;
  return n;
}

export const 单独键们 = (): string[] => Array.from(单独表);

/** 浮条能存的那些，每处一份动作 */
export const 待存动作 = (): 草稿动作[] => Array.from(动作表.values(), (取) => 取());

/** 浮条一张一张存时用：先记名单，轮到谁才现取它最新的动作 */
export const 浮条键们 = (): string[] => Array.from(动作表.keys());
export const 取动作 = (k: string): 草稿动作 | undefined => 动作表.get(k)?.();

/** 全部作废（放弃改动关掉时） */
export function 清没存(): void {
  待存动作().forEach((a) => a.弃());
  表.clear();
  动作表.clear();
  单独表.clear();
  通知();
}

/** 现在有没存改动的 key 们（「去保存」据此找 data-dirty-key 标记的卡） */
export function 脏键们(): string[] {
  return Array.from(表.keys());
}

const 标记属性 = "data-dirty-key";
const 摘标记 = (key: string) => document.querySelectorAll(`[${标记属性}="${key}"]`).forEach((e) => e.removeAttribute(标记属性));

/**
 * 页签里调：key 唯一，数 = 这一块改了几项没存（0 = 都存了）。
 * 变脏的当下，把焦点所在的那张卡（.ant-card，没有就取所在的段）标上 data-dirty-key=key，变干净 / 卸载时摘掉
 */
export function useDirtyMark(key: string, 数: number, 动作?: 草稿动作 | "单独"): void {
  const 类 = 动作 === "单独" ? "单独" : 动作 ? "浮条" : "";
  const 最新 = useRef(动作);
  useEffect(() => {
    最新.current = 动作;
  });
  useEffect(() => {
    // 没草稿的不碰这张表：同一页签拆成几段各挂一份时，没草稿的那份不能清掉别人登记的（第四趟审后修）
    if (数 <= 0) return;
    表.set(key, 数);
    if (类 === "浮条") 动作表.set(key, () => 最新.current as 草稿动作);
    if (类 === "单独") 单独表.add(key);
    const 焦 = document.activeElement;
    const 卡 = 焦 instanceof Element ? (焦.closest(".ant-card") ?? 焦.closest("[data-set-sec]")) : null;
    if (卡 && !卡.hasAttribute(标记属性)) { 摘标记(key); 卡.setAttribute(标记属性, key); }
    通知();
    return () => { 表.delete(key); 动作表.delete(key); 单独表.delete(key); 摘标记(key); 通知(); };
  }, [key, 数, 类]);
}
