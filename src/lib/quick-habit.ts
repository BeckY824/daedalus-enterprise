"use client";

/**
 * AI 框快捷提问按本人常用排前（T-1095）：只记在本人浏览器（按账号分开，只记按钮名和点过几次），不建表、不查库。
 * 次数一样的（包括都没点过）照原顺序。
 */
import type { 快捷项 } from "@/components/AiQuickAsks";
import { useLocalPref } from "./local-pref";

const 没记过: Record<string, number> = {};

export function 按常用排(项: readonly 快捷项[], 次: Record<string, number>): 快捷项[] {
  return [...项].sort((a, b) => (次[b.label] ?? 0) - (次[a.label] ?? 0));
}

/** 返回一个「排一下」的函数：钩子本身和手头有几项无关，外壳在提前返回之前就能调 */
export function useQuickHabit(userId: string | undefined): (项: readonly 快捷项[]) => 快捷项[] {
  const [次, set次] = useLocalPref(`crm:ai-quick:${userId ?? "_"}`, 没记过);
  return (项) => 按常用排(项, 次).map((x) => ({ ...x, 记: () => set次({ ...次, [x.label]: (次[x.label] ?? 0) + 1 }) }));
}
