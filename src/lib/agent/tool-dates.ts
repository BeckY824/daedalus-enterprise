/** AI 查数工具的日期区间（从 tools.ts 拆出） */
import type { Dayjs } from "dayjs";
import { dayjs } from "../utils";

const str = (v: unknown, max = 60) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/**
 * 解析模型给的日期。和 report-query 的 asDate 一条路子：不较真格式，只看能不能解析。
 * 返回 undefined 表示没给，null 表示给了但不合法——两者要分开，
 * 「没给」是不筛，「不合法」要报错，不能当成不筛然后把全库倒出来。
 */
const 日期 = (v: unknown) => {
  const s = str(v, 20);
  if (!s) return undefined;
  const d = dayjs(s);
  return d.isValid() ? d : null;
};
/** 一对 from/to：写反了换过来。返回 null 表示有不合法的 */
export const 日期区间 = (a: unknown, b: unknown) => {
  const [x, y] = [日期(a), 日期(b)];
  if (x === null || y === null) return null;
  return x && y && x.isAfter(y) ? { from: y, to: x } : { from: x, to: y };
};
/** 建成 Prisma 的 gte/lte，to 含当天——用户说「到 9 月 30 日」指那天也算 */
export const 区间条件 = (r: { from?: Dayjs; to?: Dayjs }) =>
  r.from || r.to ? { ...(r.from ? { gte: r.from.startOf("day").toDate() } : {}), ...(r.to ? { lte: r.to.endOf("day").toDate() } : {}) } : null;
