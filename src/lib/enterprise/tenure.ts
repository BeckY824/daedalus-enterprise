/**
 * 成员在职分段的判法（T-1477，纯函数）：返岗的人从返岗当天重新算，离职前没成交的不算 TA 的。
 * 一律按北京日子比，同一天算「不晚于」。
 */
import { beijingDay } from "@/lib/business-clock";

export type 在职段 = { startAt: Date | null; endAt: Date | null };

/** 从早到晚排：还在职的（endAt 空）排最后；离职时刻一样的，入职早的在前 */
export const 排段 = <T extends 在职段>(段们: readonly T[]): T[] =>
  [...段们].sort((a, b) => {
    const 末 = (x: 在职段) => x.endAt?.getTime() ?? Infinity;
    const 初 = (x: 在职段) => x.startAt?.getTime() ?? -Infinity;
    return 末(a) === 末(b) ? (初(a) < 初(b) ? -1 : 初(a) > 初(b) ? 1 : 0) : 末(a) < 末(b) ? -1 : 1;
  });

/**
 * 这条线索的成交算不算创建人自己的：
 *   没有段、当前段没填入职日 = 算；线索建在当前段入职日当天或以后 = 算；
 *   建在前面某段、且成交不晚于那段离职日 = 算；其余不算
 */
export function 算不算个人(线索建的时刻: Date, 成交时刻: Date | null, 各段: readonly 在职段[]): boolean {
  const 段们 = 排段(各段);
  const 当前 = 段们.pop();
  if (!当前?.startAt) return true;
  const 建 = beijingDay(线索建的时刻);
  if (建 >= beijingDay(当前.startAt)) return true;
  if (!成交时刻) return false;
  const 成 = beijingDay(成交时刻);
  return 段们.some((d) => !!d.endAt && (!d.startAt || 建 >= beijingDay(d.startAt)) && 建 <= beijingDay(d.endAt) && 成 <= beijingDay(d.endAt));
}

/** 「2000-01-03」→ 北京那天零点；不是真日子回 null */
export function 日子转时刻(日: unknown): Date | null {
  if (typeof 日 !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(日)) return null;
  const at = new Date(`${日}T00:00:00+08:00`);
  return Number.isNaN(at.getTime()) || beijingDay(at) !== 日 ? null : at;
}

/** 「2000-01-03」→「1 月 3 日」 */
export const 月日话 = (日: string) => `${Number(日.slice(5, 7))} 月 ${Number(日.slice(8, 10))} 日`;

/** 上次离职那一天怎么写：不是今年的带年份 */
export const 离职日话 = (日: string, 今天: string) => `${日.slice(0, 4) === 今天.slice(0, 4) ? "" : `${日.slice(0, 4)} 年 `}${月日话(日)}`;

/** 入职日期哪里不行；没问题回 null。不早于上次离职日、不晚于今天 */
export function 入职日问题(日: string, 上次离职日: string | null, 今天: string): string | null {
  if (!日子转时刻(日)) return "入职日期不对，请重新选";
  if (日 > 今天) return "入职日期不能晚于今天";
  if (上次离职日 && 日 < 上次离职日) return `入职日期不能早于上次离职日（${离职日话(上次离职日, 今天)}）`;
  return null;
}
