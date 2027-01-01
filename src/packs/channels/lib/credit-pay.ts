/**
 * 撞单奖励给多少（T-1629）：提成比例和三种固定奖的设置，和「这一行该给多少」的纯函数。
 * 提成按成交币种各算各的、不折算；三种奖是人民币固定额。没填的回 null。
 */
import type { 名单行 } from "./credit-load";

export const 奖励设置键 = "enterprise.channel_credit.pay";
export const 奖励格 = ["提成比例", "贡献奖", "协助奖", "小额奖"] as const;
export type 奖励设置 = Record<(typeof 奖励格)[number], number | null>;

const 两位内 = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v < 1e12 && Number(v.toFixed(2)) === v;
const 认得 = (格: (typeof 奖励格)[number], v: unknown): v is number =>
  两位内(v) && (格 === "提成比例" ? v >= 0 && v <= 100 : v > 0);

/** 库里读出来的：认不出的格当没填 */
export function 认奖励设置(值: unknown): 奖励设置 {
  const 源 = (值 ?? {}) as Record<string, unknown>;
  return Object.fromEntries(奖励格.map((格) => [格, 认得(格, 源[格]) ? 源[格] : null])) as 奖励设置;
}

/** 要保存的：有一格不对就整份不收，回一句话 */
export function 查奖励设置(值: unknown): { 值: 奖励设置 } | { error: string } {
  if (!值 || typeof 值 !== "object" || Array.isArray(值)) return { error: "没有收到要保存的内容" };
  const 源 = 值 as Record<string, unknown>;
  const 键 = Object.keys(源);
  if (键.length !== 奖励格.length || !奖励格.every((格) => 键.includes(格))) return { error: `要保存的内容不对：应当正好是${奖励格.join("、")}这四格` };
  for (const 格 of 奖励格) {
    const v = 源[格];
    if (v == null || 认得(格, v)) continue;
    return { error: 格 === "提成比例" ? "提成比例要填 0 到 100，最多两位小数" : `${格}要填大于 0 的金额，最多两位小数` };
  }
  return { 值: 认奖励设置(源) };
}

export function 该给多少(行: Pick<名单行, "种类" | "金额" | "确认">, 设置: 奖励设置): { 币种: string; 数: number }[] | null {
  if (行.确认?.ok === false) return null; // 市场管理判了不算
  if (行.种类 !== "渠道提成") {
    const 额 = 设置[行.种类];
    return 额 === null ? null : [{ 币种: "CNY", 数: 额 }];
  }
  const 比例 = 设置.提成比例;
  if (比例 === null || !行.金额?.length) return null;
  const 合 = new Map<string, number>();
  for (const x of 行.金额) 合.set(x.币种, (合.get(x.币种) ?? 0) + x.数);
  // 数 × 比例（百分数）正好是「分」；先收掉浮点尾巴再四舍五入
  return [...合].map(([币种, 数]) => ({ 币种, 数: Math.round(Number((数 * 比例).toPrecision(15))) / 100 }));
}
