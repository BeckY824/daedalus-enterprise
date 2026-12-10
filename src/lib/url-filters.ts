"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";

/**
 * 列表页的筛选条件：本地留一份（输入框随打随显），查的时候写进地址栏、交给服务端重新取数。
 *
 * 条件放在地址栏里，所以刷新、前进后退、把网址发给同事都还是这一屏。
 * 客户、线索、商机、跟进四张列表页原来各写一遍一模一样的 apply / 重置 / 翻页，只差一个路径。
 * 加一张新列表页：服务端 page.tsx 从 searchParams 读条件，视图里用这个钩子就行。
 */
/** 列表页重建地址：翻页、排序、改筛选、清除都走这一个；条件里空值不进地址（stat / open / onlyNew 在 filters 里，所以随之回传，清除时跟着清掉） */
export function 拼列表地址(path: string, 每页: number | undefined, 条件: Record<string, string | number>): string {
  const q = new URLSearchParams();
  if (每页) q.set("pageSize", String(每页));
  for (const [k, v] of Object.entries(条件)) if (v) q.set(k, String(v));
  return q.size ? `${path}?${q}` : path;
}

export function useUrlFilters<F extends Record<string, string>>(path: string, 初始: F, 初始每页?: number, 固定?: Record<string, string>) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [f, setF] = useState(初始);
  const [每页, set每页] = useState(初始每页);
  const snapshot = JSON.stringify([初始, 初始每页]);
  const [previous, setPrevious] = useState(snapshot);
  // 服务端前进/后退传回新的筛选时同步；草稿变化不重置自己。
  if (previous !== snapshot) {
    setPrevious(snapshot); setF(初始); set每页(初始每页);
  }

  const 去 = (条件: Record<string, string | number>) => {
    // 固定参数不属于筛选（如客户页 view=out），翻页、筛选、重置都带着，不然一筛就掉回另一个视图
    const 址 = 拼列表地址(path, 每页, { ...条件, ...(固定 ?? {}) });
    startTransition(() => router.push(址, { scroll: false }));
  };

  return {
    f,
    setF,
    /** 服务端在取新的一页，表格据此转圈 */
    pending,
    /** 改几项条件并按新条件重查（回到第一页） */
    apply(next: Partial<F> = {}) {
      const merged = { ...f, ...next };
      setF(merged);
      去(merged);
    },
    /** 条件不动，只翻页 */
    翻页(page: number, pageSize: number) {
      set每页(pageSize);
      去({ ...f, page, pageSize });
    },
    /** 清掉所有条件，回到全部 */
    reset() {
      setF(Object.fromEntries(Object.keys(f).map((k) => [k, ""])) as F);
      去({});
    },
  };
}
