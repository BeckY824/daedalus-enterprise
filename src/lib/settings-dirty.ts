"use client";
/**
 * 设置里「改了还没存」的登记（原型 st.dirty）：各页签登记自己有几项没存，设置浮层关之前问一句。
 * 模块级的一张表就够：同一时刻只开一个设置浮层；页签卸了自动注销。
 */
import { useEffect } from "react";

const 表 = new Map<string, number>();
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

/** 全部作废（放弃改动关掉时） */
export function 清没存(): void {
  表.clear();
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
export function useDirtyMark(key: string, 数: number): void {
  useEffect(() => {
    // 没草稿的不碰这张表：同一页签拆成几段各挂一份时，没草稿的那份不能清掉别人登记的（第四趟审后修）
    if (数 <= 0) return;
    表.set(key, 数);
    const 焦 = document.activeElement;
    const 卡 = 焦 instanceof Element ? (焦.closest(".ant-card") ?? 焦.closest("[data-set-sec]")) : null;
    if (卡 && !卡.hasAttribute(标记属性)) { 摘标记(key); 卡.setAttribute(标记属性, key); }
    通知();
    return () => { 表.delete(key); 摘标记(key); 通知(); };
  }, [key, 数]);
}
