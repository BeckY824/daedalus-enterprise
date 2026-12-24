import { beijingDay } from "@/lib/business-clock";
import { 周一of, 加天 } from "@/lib/project/eff-talk";

/**
 * 跟进活跃点阵（T-1093）：把沟通的时刻按北京日归到最近 28 天（含今天）。
 * 本周 = 北京周一到今天；上周同期 = 上周一到 7 天前的这一刻（和整周比，周一周二总显示「少」）。
 */
export const 点阵天数 = 28;

export type 点阵 = {
  /** 旧的在前，最后一格是今天；档 0 = 当天没有 */
  天: { 日: string; 条: number; 档: 0 | 1 | 2 | 3 | 4 }[];
  本周: number;
  上周同期: number;
};

/** 这 28 天第一天的北京日期 */
export const 点阵起日 = (now: Date): string => 加天(beijingDay(now), 1 - 点阵天数);

export function 算点阵(时间们: readonly Date[], now: { toDate(): Date }): 点阵 {
  const 今 = now.toDate();
  const 起 = 点阵起日(今);
  const 按天 = new Map<string, number>();
  for (const t of 时间们) {
    const d = beijingDay(t);
    按天.set(d, (按天.get(d) ?? 0) + 1);
  }
  const 日们 = Array.from({ length: 点阵天数 }, (_, i) => 加天(起, i));
  const 条们 = 日们.map((d) => 按天.get(d) ?? 0);
  // 按这 28 天里最多的那天分 4 档（团队合起来一天几十条也分得出深浅）；最多不到 4 条时一条算一档
  const 顶 = Math.max(4, ...条们);
  const 一周一 = 周一of(今);
  const 上周一 = 加天(一周一, -7), 七天前 = 今.getTime() - 7 * 86_400_000;
  const 合 = (在: (d: string) => boolean) => 日们.reduce((s, d, i) => (在(d) ? s + 条们[i] : s), 0);
  return {
    天: 日们.map((d, i) => ({ 日: `${Number(d.slice(5, 7))} 月 ${Number(d.slice(8, 10))} 日`, 条: 条们[i], 档: Math.ceil((条们[i] * 4) / 顶) as 0 | 1 | 2 | 3 | 4 })),
    本周: 合((d) => d >= 一周一),
    上周同期: 时间们.filter((t) => beijingDay(t) >= 上周一 && t.getTime() <= 七天前).length,
  };
}

export function 周比话(本周: number, 上周同期: number): string {
  const 差 = 本周 - 上周同期;
  return `本周 ${本周} 条，${差 ? `比上周同期${差 > 0 ? "多" : "少"} ${Math.abs(差)} 条` : "和上周同期一样"}`;
}
