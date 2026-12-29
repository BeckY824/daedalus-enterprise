/**
 * 渠道看板底数里去掉系统补建的那一份（T-1521），给 metrics.ts 的看板一屏、低效预警用。
 */
import type { 渠道期数 } from "@/lib/enterprise/channel-dash";

/** 同 channel-dash.ts 判够占比（那边引用 metrics.ts，这里不反着引值） */
const 判够占比 = 0.5;

/** 几个渠道合起来、去掉补建的线索 / 已判定 / 有效：线索→商机换不换分母、低效预警都用它；卡片上的个数和有效率不用（T-1521） */
export function 去补建数(们: readonly 渠道期数[]): { 线索: number; 已判定: number; 有效: number } {
  const 和 = (f: (d: 渠道期数) => number) => 们.reduce((s, d) => s + f(d), 0);
  return { 线索: 和((d) => d.线索 - (d.补建线索 ?? 0)), 已判定: 和((d) => d.已判定 - (d.补建已判定 ?? 0)), 有效: 和((d) => d.有效 - (d.补建有效 ?? 0)) };
}
/** 线索→商机的分母：真线索判够一半改用有效线索，否则（含没有真线索）用总线索 */
export function 转化分母(真: { 线索: number; 已判定: number }): "总线索" | "有效线索" {
  return 真.已判定 > 0 && 真.已判定 >= 真.线索 * 判够占比 ? "有效线索" : "总线索";
}
