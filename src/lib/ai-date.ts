import { dayjs } from "./utils";

/**
 * 给模型看的日期：今年的写「MM-DD」，不是今年的写全「YYYY-MM-DD」（年份按北京日）。
 * 不带年时，跨年后模型可能把去年的「12-31」当成今年还没到的日子。界面上的短日期不走这里。
 */
export function 给AI日期(d: Date | string | number | null, a: { 钟点?: boolean; 今?: Date | string | number } = {}): string {
  const 天 = dayjs(d);
  return 天.format(`${天.year() === dayjs(a.今).year() ? "MM-DD" : "YYYY-MM-DD"}${a.钟点 ? " HH:mm" : ""}`);
}
