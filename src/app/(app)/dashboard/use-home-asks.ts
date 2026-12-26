"use client";
/**
 * 首页快捷提问按本人近 14 天常问排（T-1117，和 AI 浮窗同一份次数），排完才截 6 个。
 * 点过就定住眼下的顺序：「填进输入框」那种点完示例还摆着，不能在手底下换位置。
 */
import { useState } from "react";
import { useQuickHabit } from "@/lib/quick-habit";

export function useHomeAsks<T extends { label: string; 不记?: true }>(userId: string | undefined, 项: readonly T[], 钟?: () => Date): (T & { 记: () => void })[] {
  const 常用排 = useQuickHabit(userId, 钟);
  const [定序, set定序] = useState<readonly string[] | null>(null);
  const 排好 = 常用排(项);
  const 序 = 定序 ?? 排好.map((x) => x.label);
  return 排好
    .sort((a, b) => 序.indexOf(a.label) - 序.indexOf(b.label))
    .slice(0, 6)
    .map((x) => ({ ...x, 记: () => { set定序(序); if (!x.不记) x.记(); } }));
}
