/**
 * 首次跟进「没联系上」顺延的纯判断（T-1372，E-1661 第 1 条 B、E-1667：如实填并附凭据，有次数上限）。只算，不读写库。
 */
import { 是工作日, 北京日, 下一天 } from "./cn-workday";

export { 顺延次数默认, 顺延次数key, 最多顺延次数, 是顺延次数, 认顺延次数, 认顺延次数原文 } from "./no-reach-max";

/** 再联系时间最晚到哪一刻：下一个工作日（北京）的最后一分钟 */
export function 再联系最晚(现在: Date): Date {
  let 日 = 下一天(北京日(现在));
  while (!是工作日(日)) 日 = 下一天(日);
  return new Date(Date.parse(`${日}T23:59:00+08:00`));
}

/** 再联系时间哪里不对；对 = null */
export function 再联系时间错(再联系: Date, 现在: Date): string | null {
  if (Number.isNaN(再联系.getTime())) return "请填再联系的时间";
  if (再联系.getTime() <= 现在.getTime()) return "再联系的时间要晚于现在";
  if (再联系.getTime() > 再联系最晚(现在).getTime()) return "再联系的时间最晚到下一个工作日结束";
  return null;
}

/** 已经顺延 已顺延 次、上限 上限：这一次记了还顺不顺延；用完回给记沟通那处写的话 */
export function 顺延判断(已顺延: number, 上限: number): { 顺延: true } | { 顺延: false; 话: string } {
  return 已顺延 < 上限 ? { 顺延: true } : { 顺延: false, 话: `已经顺延 ${已顺延} 次，这次记了也不再顺延` };
}

/** 记沟通界面摆不摆「没联系上」（服务端给，null = 整个不出）：次数上限、已用、默认和最晚的再联系时刻（ISO） */
export type 没联系上须知 = { 上限: number; 已用: number; 默认: string; 最晚: string };
