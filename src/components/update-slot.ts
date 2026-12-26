"use client";

import { useSyncExternalStore } from "react";

/** 「有新版本」那张小卡落在哪：壳（AppShell）把左栏底 / 手机顶栏下面的空位交过来，UpdateBanner 把卡画进去；没有壳的地方卡自己浮在左下角 */
let 槽: HTMLElement | null = null;
const 听的 = new Set<() => void>();

export function 设更新槽(节点: HTMLElement | null) {
  if (槽 === 节点) return;
  槽 = 节点;
  for (const f of 听的) f();
}

export function useUpdate槽() {
  return useSyncExternalStore(
    (f) => {
      听的.add(f);
      return () => void 听的.delete(f);
    },
    () => 槽,
    () => null,
  );
}
