/** 首次跟进「没联系上」最多给几次半小时：设置页（浏览器）也用，别在这里引读库的东西（T-1372） */

/** 同一条线索、同一位负责人最多多给几次半小时的默认值（组织可改） */
export const 顺延次数默认 = 1;
/** 次数上限存哪（Setting，JSON 数字）和能设的范围 */
export const 顺延次数key = "enterprise.no_reach.max";
export const 最多顺延次数 = 5;
export const 是顺延次数 = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 最多顺延次数;
/** getSetting 读出来的值；没存过、存坏了按默认 */
export const 认顺延次数 = (v: unknown): number => (是顺延次数(v) ? v : 顺延次数默认);
/** Setting 行的原文（事务里直接读行用） */
export function 认顺延次数原文(raw: string | null | undefined): number {
  try { return 认顺延次数(JSON.parse(raw ?? "null")); } catch { return 顺延次数默认; }
}
