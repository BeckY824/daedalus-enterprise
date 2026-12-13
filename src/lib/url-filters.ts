"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useLocalPref } from "@/lib/local-pref";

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

/** 记住的每页条数能不能用：只认 10–100 的整数（和服务端 page.tsx 夹的范围一致），别的当没记过 */
export function 可用的每页(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v) && v >= 10 && v <= 100;
}

/**
 * 记每页键：给了就把「条/页」记在这台机器上（和列设置同一套 useLocalPref，丢了回默认）；
 * 下次从侧栏进来、地址上没带 pageSize 时，打开那一刻按记的条数查一次（只一次，之后地址栏说了算）。
 */
export function useUrlFilters<F extends Record<string, string>>(path: string, 初始: F, 初始每页?: number, 固定?: Record<string, string>, 记每页键?: string) {
  const router = useRouter();
  const 地址带了每页 = useSearchParams().has("pageSize");
  const [记的每页, 记下每页] = useLocalPref<number | null>(`list-size:${记每页键 ?? "-"}`, null);
  const 已恢复 = useRef(false);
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

  useEffect(() => {
    if (!记每页键 || 已恢复.current) return;
    已恢复.current = true;
    if (!地址带了每页 && 可用的每页(记的每页) && 记的每页 !== 初始每页) 去({ ...f, page: 1, pageSize: 记的每页 });
    // 只在打开那一刻看一次
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      if (记每页键 && pageSize !== 每页) 记下每页(pageSize);
      去({ ...f, page, pageSize });
    },
    /** 清掉所有条件，回到全部 */
    reset() {
      setF(Object.fromEntries(Object.keys(f).map((k) => [k, ""])) as F);
      去({});
    },
  };
}
