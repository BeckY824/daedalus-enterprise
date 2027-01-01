"use client";

/**
 * 复盘页换地址的共用一处（T-1765）：外壳（看谁、时间、页签）和各页签里的筛选改的是同一条地址。
 * 上一次发出去、新页还没回来时再改一样，要从发出去的那条往上拼，否则上一次选的会丢。新地址到了、走开了就清掉——
 * 只由外壳清：页签内容换页时会先卸下来换成骨架，那会儿清就丢了。
 */
import { useLayoutEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";

let 在途: string | null = null;

export function usePendingParams() {
  const router = useRouter();
  const 已到 = useSearchParams().toString();
  /** 最后一次发出去的参数；没有在途的就是当前地址 */
  const 底 = () => 在途 ?? 已到;
  /** 发出去之前记一笔；和当前地址一样的不会有「新地址到了」，不记 */
  const 记 = (查询: string) => { 在途 = 查询 === 已到 ? null : 查询; };
  /** 页签里的筛选用：替换地址，不进历史；进历史 = 按返回能退回来（点开明细框） */
  const 换 = (q: URLSearchParams, 进历史 = false) => {
    const t = q.toString();
    记(t);
    router[进历史 ? "push" : "replace"](`/overview${t ? `?${t}` : ""}`, { scroll: false });
  };
  return { 底, 起: () => new URLSearchParams(底()), 记, 换 };
}

/** 外壳用一次：新地址到了、离开复盘页，清掉记的那一笔 */
export function usePendingParamsReset(已到: string) {
  useLayoutEffect(() => {
    在途 = null;
    return () => { 在途 = null; };
  }, [已到]);
}
