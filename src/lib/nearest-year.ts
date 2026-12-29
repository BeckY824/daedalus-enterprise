import type { Dayjs } from "dayjs";

/**
 * 手打「03-05 10:00」没写年份时补哪一年（T-1659 实操点出）。以后 = 约下次的格：取今天起最近的一次，年底约明年 3 月不会落到已经过去的今年 3 月；
 * 以前 = 记发生时间的格：取到今天为止最近的一次，年初补记上个月 12 月不会跑到今年年底。
 * 按「现在」那边的日子比（认出的年是电脑本机的，跨年那几小时可能和北京差一年）。写了年份的不动。
 */
export function 补近年(字: string, 认出: Dayjs, 现在: Dayjs, 往: "以后" | "以前" = "以后"): Dayjs {
  if (!/^\s*\d{1,2}-\d{1,2}(\s|$)/.test(字)) return 认出;
  const 今 = 现在.format("YYYY-MM-DD"), 年 = 现在.year();
  const 候选 = [年 - 1, 年, 年 + 1].map((y) => 认出.year(y)).filter((d) => d.date() === 认出.date());
  const 日 = (d: Dayjs) => d.format("YYYY-MM-DD");
  return (往 === "以后" ? 候选.find((d) => 日(d) >= 今) : 候选.filter((d) => 日(d) <= 今).pop()) ?? 认出;
}
