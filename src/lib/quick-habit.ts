"use client";

/**
 * AI 框和首页的快捷提问按本人近 14 天常问排前（T-1095）：只记在本人浏览器（按账号分开，只记按钮名、点过几次和哪天点的），不建表、不查库。
 * 次数一样的（包括都没点过）照原顺序。
 * 升级前只存了累计次数：当作底数，从升级那天起 14 天内按比例退出，不一下清零。
 */
import { useEffect } from "react";
import { useLocalPref } from "./local-pref";
import { calendarDay, calendarDaysBetween } from "./schedule-date";

type 次表 = Record<string, number>;
type 记录 = { 天?: Record<string, 次表>; 底?: { 起: string; 次: 次表 } };

const 窗 = 14;
const 没记过: 记录 = {};

/** 升级前的样子：按钮名直接对次数 */
const 是老的 = (v: 记录) => Object.values(v).some((x) => typeof x === "number");

/** 换成现在的样子，过了窗口的天和底数丢掉 */
function 整理(v: 记录, 今: string): { 天: Record<string, 次表>; 底?: { 起: string; 次: 次表 } } {
  if (是老的(v)) return { 天: {}, 底: { 起: 今, 次: v as unknown as 次表 } };
  const 在窗 = (d: string) => calendarDaysBetween(d, 今) < 窗;
  return { 天: Object.fromEntries(Object.entries(v.天 ?? {}).filter(([d]) => 在窗(d))), ...(v.底 && 在窗(v.底.起) ? { 底: v.底 } : {}) };
}

function 算次(v: 记录, 今: string): 次表 {
  const { 天, 底 } = 整理(v, 今);
  const 出: 次表 = {};
  const 加 = (表: 次表, 份: number) => { for (const [k, n] of Object.entries(表)) 出[k] = (出[k] ?? 0) + n * 份; };
  for (const 表 of Object.values(天)) 加(表, 1);
  if (底) 加(底.次, Math.min(1, (窗 - calendarDaysBetween(底.起, 今)) / 窗));
  return 出;
}

export function 按常用排<T extends { label: string }>(项: readonly T[], 次: 次表): T[] {
  return [...项].sort((a, b) => (次[b.label] ?? 0) - (次[a.label] ?? 0));
}

const 现在 = () => new Date();

/** 返回一个「排一下」的函数：钩子本身和手头有几项无关，外壳在提前返回之前就能调。钟只给测试换 */
export function useQuickHabit(userId: string | undefined, 钟: () => Date = 现在): <T extends { label: string }>(项: readonly T[]) => (T & { 记: () => void })[] {
  const [记, set记] = useLocalPref(`crm:ai-quick:${userId ?? "_"}`, 没记过);
  // 老格式一读到就记下起算日：不然一直不点，老次数永远退不出
  useEffect(() => {
    if (是老的(记)) set记(整理(记, calendarDay(钟())));
  }, [记, set记, 钟]);
  const 记一次 = (label: string) => {
    const 今 = calendarDay(钟());
    const 新 = 整理(记, 今);
    set记({ ...新, 天: { ...新.天, [今]: { ...新.天[今], [label]: (新.天[今]?.[label] ?? 0) + 1 } } });
  };
  return <T extends { label: string }>(项: readonly T[]) => 按常用排(项, 算次(记, calendarDay(钟()))).map((x) => ({ ...x, 记: () => 记一次(x.label) }));
}
