"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";

/**
 * 办完一件要刷新页面的「忙」：一直忙到新样子出来。
 * router.refresh 不等新内容就返回，紧接着放掉忙，页面有几秒还是旧的、钮却能再点（财务几张卡实操看到）。
 * 用法同 useState：忙、set忙，另给 刷新（代替 router.refresh）；刷新没回来时，忙 还是办的那一处。
 */
export function useBusyRefresh<T>(空: T): [忙: T, set忙: (v: T) => void, 刷新: () => void] {
  const router = useRouter();
  const [在办, set在办] = useState<T>(空);
  const [末次, set末次] = useState<T>(空);
  const [刷着, 开始刷] = useTransition();
  const set忙 = useCallback((v: T) => { set在办(() => v); if (v !== 空) set末次(() => v); }, [空]);
  const 刷新 = useCallback(() => 开始刷(() => router.refresh()), [router]);
  return [刷着 && 在办 === 空 ? 末次 : 在办, set忙, 刷新];
}

/** 刷新一直不回来，框最多再等这么久 */
const 等新样子上限 = 20_000;

/**
 * 保存成了的框：等新样子出来（忙 放掉）才收，收了马上再开带的就是刚存的数。
 * 办成了调回的第二个；等太久也收，关(true)，外面提示刷新。
 */
export function useCloseWhenFresh(忙: unknown, 关: (超时: boolean) => void): [成了: boolean, 办成: () => void] {
  const [成了, set成了] = useState(false);
  const 收 = useRef(关);
  useEffect(() => { 收.current = 关; });
  useEffect(() => {
    if (!成了) return;
    if (!忙) return 收.current(false);
    const t = setTimeout(() => 收.current(true), 等新样子上限);
    return () => clearTimeout(t);
  }, [成了, 忙]);
  return [成了, useCallback(() => set成了(true), [])];
}
