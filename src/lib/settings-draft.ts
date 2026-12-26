"use client";
/**
 * 设置卡草稿比对、放弃用的「底」：存成功就记交出去的那份，不等页面刷新（否则这空当里点放弃会退回存之前的值，再存一次就改回去了）。
 * 页面上的值一变（刷新到了 / 别人改了）就听页面的。
 */
import { useState } from "react";
import type { 做的结果 } from "@/lib/confirm-result";

export function useSaved<T>(页值: T): [T, (交: T) => void] {
  const 串 = JSON.stringify(页值);
  const [上, set上] = useState(串);
  const [记, set记] = useState<{ 值: T } | null>(null);
  if (上 !== 串) {
    set上(串);
    set记(null);
  }
  return [记 ? 记.值 : 页值, (交: T) => set记({ 值: 交 })];
}

/** 存一下，没明说失败就当成了 */
export async function 存记<R extends 做的结果>(存: () => R | Promise<R>, 成: () => void): Promise<R> {
  const r = await 存();
  if (!(r && typeof r === "object" && "ok" in r && !r.ok)) 成();
  return r;
}
