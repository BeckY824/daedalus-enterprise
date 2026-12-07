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

/** 页签里调：key 唯一，数 = 这一块改了几项没存（0 = 都存了） */
export function useDirtyMark(key: string, 数: number): void {
  useEffect(() => {
    if (数 > 0) 表.set(key, 数);
    else 表.delete(key);
    通知();
    return () => { 表.delete(key); 通知(); };
  }, [key, 数]);
}
