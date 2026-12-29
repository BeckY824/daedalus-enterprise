"use client";

/**
 * 向导管打字格的把手（T-1475）：打字格把字延后交给表单，向导有两件事要自己说了算。
 * - 交清：等完服务端读稿、名片和粘贴回填之前，各格挂着的字（拼着的也算）先当场交给表单
 * - 作废：清草稿时挂着的字不再交；清之前就排着的改动，晚一步算出来也不许把草稿存回来。封 = 建成了，这张表往后都不存
 * 走 Context 发给各格，不用一格一格传
 */
import { createContext } from "react";
import { 存草稿 } from "@/lib/form-draft";

type 格子 = { 交清: (拼着也交: boolean) => void; 作废: () => void };

export function 造把手(全名: string) {
  const 格们 = new Set<格子>();
  let 代 = 0, 封 = false;
  return {
    登记(格: 格子): () => void { 格们.add(格); return () => void 格们.delete(格); },
    交清() { for (const 格 of 格们) 格.交清(true); },
    作废(建成?: boolean) {
      代++;
      if (建成) 封 = true; // 框正要关，格里的字不动，只是不再存
      else for (const 格 of 格们) 格.作废();
    },
    封了: () => 封,
    /** 改稿那一刻取，算稿时用：中间清过草稿的不存。返回存了没有 */
    存稿口(): (稿: unknown) => boolean {
      const 这代 = 代;
      return (稿) => 这代 === 代 && !封 && (存草稿(全名, { 稿 }), true);
    },
  };
}
export type 把手 = ReturnType<typeof 造把手>;
export const 打字把手 = createContext<把手 | null>(null);
