"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { 初始状态, 归约, type 卡种, type 事件, type 换人态 } from "@/lib/swap-state";

/** 换人状态库：状态放 ref（异步回调里能同步读到最新），变一次通知重画。清单挂一份，单张卡自己挂一份。 */
export type 同换 = { 状态: 换人态; 读: () => 换人态; 发: (e: 事件) => void; 新令: () => number };
export function use换人库(卡们: readonly 卡种[]): 同换 {
  const ref = useRef<换人态>(null as unknown as 换人态);
  if (!ref.current) ref.current = 初始状态(卡们);
  const [状态, set状态] = useState(ref.current);
  const 令 = useRef(0);
  const 发 = useCallback((e: 事件) => { ref.current = 归约(ref.current, e); set状态(ref.current); }, []);
  const 读 = useCallback(() => ref.current, []);
  const 新令 = useCallback(() => ++令.current, []);
  return { 状态, 读, 发, 新令 };
}

/**
 * 取项目（记沟通卡按客户取在推项目）：超时只出提示和「重试」、不作废，同一位客户晚到照收；换了客户旧的作废。
 * 结果交给 收（Card 里放进自己的项目选项），成败 / 超时都报给换人状态。
 */
export function use取项目<T extends { ok: boolean }>(客户: string | null, 重试: number, id: string, 发: (e: 事件) => void, 取: (客户: string) => Promise<T>, 收: (r: T | null, 客户: string) => void, 毫秒: number) {
  const 现客户 = useRef(客户);
  useEffect(() => { 现客户.current = 客户; });
  useEffect(() => {
    if (!客户) return;
    const 现在 = () => 现客户.current === 客户;
    发({ 类: "项目请求", id, 客户 });
    const 钟 = setTimeout(() => { if (现在()) 发({ 类: "项目超时", id, 客户 }); }, 毫秒);
    const 完 = (r: T | null) => { if (!现在()) return; clearTimeout(钟); 收(r, 客户); 发({ 类: r?.ok ? "项目到" : "项目败", id, 客户 }); };
    取(客户).then(完, () => 完(null));
    return () => clearTimeout(钟);
    // 取 / 收 每次渲染都是新函数：只按客户和重试重取
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [客户, 重试, 发, id]);
}
