/**
 * 项目金额总览卡的回款%（纯函数，浏览器和服务端共用）：
 * 回款% = 当前回款合计 ÷ 分母 × 100，保留一位小数，超过 100% 照实写不封顶；
 * 分母 = 结算金额优先（填了且大于 0），没有用合同金额；只在回款全是同一币种、且和分母同币种时算，其余 null（界面写「—」）。
 */
export type 回款分母 = { 数: number | null | undefined; 币: string | null | undefined };

/** 选分母：结算金额填了（大于 0）用结算，否则用合同金额；两样都没有 = { 数: null } */
export function 选回款分母(结算: 回款分母 | null | undefined, 合同: 回款分母 | null | undefined): 回款分母 & { 来源: "结算金额" | "合同金额" | null } {
  const 有 = (x: 回款分母 | null | undefined) => x != null && x.数 != null && Number.isFinite(x.数) && x.数 > 0;
  if (结算 && 有(结算)) return { ...结算, 来源: "结算金额" };
  if (合同 && 有(合同)) return { ...合同, 来源: "合同金额" };
  return { 数: null, 币: null, 来源: null };
}

export type 回款百分比结果 = { 比: number | null; 因: "没有回款" | "没有分母" | "币种不同" | null };

export function 回款百分比(回款们: ReadonlyArray<{ amount: number; currency: string }>, 分母: 回款分母): 回款百分比结果 {
  if (!回款们.length) return { 比: null, 因: "没有回款" };
  if (分母.数 == null || !Number.isFinite(分母.数) || 分母.数 <= 0 || !分母.币) return { 比: null, 因: "没有分母" };
  if (回款们.some((x) => x.currency !== 分母.币)) return { 比: null, 因: "币种不同" };
  const 合计 = 回款们.reduce((s, x) => s + x.amount, 0);
  if (!Number.isFinite(合计)) return { 比: null, 因: "没有分母" };
  return { 比: Math.round((合计 / 分母.数) * 1000) / 10, 因: null };
}

export const 回款比没算话: Record<NonNullable<回款百分比结果["因"]>, string> = {
  没有回款: "还没有回款",
  没有分母: "结算金额和合同金额都没填，不算回款%",
  币种不同: "币种不同，不计算百分比",
};
