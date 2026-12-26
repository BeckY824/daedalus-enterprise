"use client";

/**
 * 自己读数据的开关（飞书推送、通讯录同步、录音点评）：原段和「功能开关」页同时在页上时读同一份，一处拨了另一处跟着变（T-1106）。
 * 没有人在看了就丢掉，下次进来照旧从「还没读到」开始
 */
import { useEffect, useSyncExternalStore } from "react";

export function createSharedRead<T>() {
  let 值: T | null = null;
  const 听着 = new Set<() => void>();
  const 放 = (v: T) => { 值 = v; 听着.forEach((f) => f()); };
  const 订 = (f: () => void) => { 听着.add(f); return () => { 听着.delete(f); if (!听着.size) 值 = null; }; };
  return {
    放,
    /** 读 = 挂上时读一次（回 null / undefined = 不认，保持没读到）；不给 = 只看 */
    useValue(读?: () => Promise<T | null | undefined>): T | null {
      const v = useSyncExternalStore(订, () => 值, () => null);
      useEffect(() => {
        let 还在 = true;
        读?.().then((r) => { if (还在 && r) 放(r); }).catch(() => {});
        return () => { 还在 = false; };
      // eslint-disable-next-line react-hooks/exhaustive-deps -- 只在挂上 / 从不读变成读时读
      }, [!!读]);
      return v;
    },
  };
}
