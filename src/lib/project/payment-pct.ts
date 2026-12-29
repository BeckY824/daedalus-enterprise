import { 订单展示金额含来源 } from "./order-amount";
import { 原到账编号 } from "./finance-board/money";
import { 合计文字, 按币种合计 } from "../currency";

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

export type 回款百分比结果 = { 比: number | null; 因: "没有回款" | "没有分母" | "币种不同" | "结算币种没填" | null };

export function 回款百分比(回款们: ReadonlyArray<{ amount: number; currency: string; bankFee?: number }>, 分母: 回款分母): 回款百分比结果 {
  if (!回款们.length) return { 比: null, 因: "没有回款" };
  if (分母.数 == null || !Number.isFinite(分母.数) || 分母.数 <= 0 || !分母.币) return { 比: null, 因: "没有分母" };
  // 退到 0 的外币行不参与（先付错币种、全退、换币种重付）；全部退到 0 时合计 0，照写 0%
  const 有钱 = 回款们.filter((x) => x.amount !== 0 || x.currency === 分母.币);
  if (有钱.some((x) => x.currency !== 分母.币)) return { 比: null, 因: "币种不同" };
  // 银行手续费按收到算（T-1638），只补到收满为止；退光的那笔不算
  const 真 = 有钱.reduce((s, x) => s + x.amount, 0), 费 = 有钱.reduce((s, x) => s + (x.amount > 0 ? x.bankFee ?? 0 : 0), 0);
  const 合计 = Math.max(真, Math.min(分母.数, 真 + 费));
  if (!Number.isFinite(合计)) return { 比: null, 因: "没有分母" };
  const 比 = Math.round((合计 / 分母.数) * 1000) / 10;
  // 还差一点没收齐的不进位成 100%（差半分以上才算没齐）
  return { 比: 比 === 100 && 分母.数 - 合计 >= 0.005 ? 99.9 : 比, 因: null };
}

export const 回款比没算话: Record<NonNullable<回款百分比结果["因"]>, string> = {
  没有回款: "还没有回款",
  没有分母: "结算金额和合同金额都没填，不算回款%",
  币种不同: "币种不同，不计算百分比",
  结算币种没填: "结算币种没填，不算回款%",
};

export type 回款比入参 = {
  /** 结算格（「财务管理」开着才有）；订单 = 在订单阶段 */
  结算: { 订单: boolean; 状态: string | null; 金额: number | null; 币种: string | null } | null;
  合同: { 数: number | null; 币: string | null | undefined };
  /** 生效合同按币种的合计（p.合同卡?.合计）；没开多合同 = 不传 */
  合同合计币种数?: number;
};

/**
 * 回款%（总览卡）：分母口径同 订单展示金额含来源（order-amount.ts）——订单阶段且结算**已确认**用结算金额，
 * 否则用合同金额；待确认的结算、不在订单阶段的结算都不当分母；预计成交金额不当分母。
 * 用合同金额时若生效合同币种多于 1 种（合同金额只带主币种那份），不同币种不能相加 = 「币种不同」。
 */
export function 回款分母of(入: 回款比入参): { 数: number | null; 币: string | null; 因: 回款百分比结果["因"] } {
  const 展 = 订单展示金额含来源(
    {
      phase: "订单", amount: 0, currency: 入.合同.币 ?? "",
      contractAmount: 入.合同.数, contractCurrency: 入.合同.币,
      settleAmount: 入.结算?.金额 ?? null, settleCurrency: 入.结算?.币种 ?? null, settleStatus: 入.结算?.状态 ?? null,
    },
    !!入.结算?.订单,
  );
  if (展.来源 === "预计") return { 数: null, 币: null, 因: null };
  if (展.来源 === "结算" && !入.结算?.币种) return { 数: null, 币: null, 因: "结算币种没填" };
  if (展.来源 === "合同" && (入.合同合计币种数 ?? 0) > 1) return { 数: null, 币: null, 因: "币种不同" };
  return { 数: 展.数, 币: 展.币种, 因: null };
}

export function 回款比(回款们: ReadonlyArray<{ amount: number; currency: string; bankFee?: number }>, 入: 回款比入参): 回款百分比结果 {
  if (!回款们.length) return { 比: null, 因: "没有回款" };
  const 母 = 回款分母of(入);
  if (母.因) return { 比: null, 因: 母.因 };
  return 回款百分比(回款们, { 数: 母.数, 币: 母.币 });
}

/** 一笔已确认的退款（项目页用；没确认、已撤回的不传进来） */
export type 已退款 = { paymentId: string; currency: string; amount: number };

/**
 * 回款减掉已确认的退款，按币种各减各的。
 * 这里含还没经财务确认的回款；财务总览「已收」只算确认过的，两边数可以不一样（待确认多少见 待确认字）。
 * 退款从它退的那一笔上减（那笔的汇率跟着走）；找不到原到账的单独排在最后、记负数。没有退款原样返回。
 */
export function 减退款<T extends { id: string; amount: number; currency: string }>(回款们: T[], 退们: readonly 已退款[] | undefined): Array<T | { amount: number; currency: string }> {
  if (!退们?.length) return 回款们;
  const 分 = (n: number) => Math.round(n * 100);
  const 各笔 = 回款们.map((x) => ({ ...x, amount: (分(x.amount) - 退们.filter((r) => 原到账编号(r.paymentId) === x.id).reduce((s, r) => s + 分(r.amount), 0)) / 100 }));
  const 没主 = 退们.filter((r) => !回款们.some((x) => x.id === 原到账编号(r.paymentId)));
  return [...各笔, ...没主.map((r) => ({ amount: -r.amount, currency: r.currency }))];
}

/** 这笔还等财务确认。财务看过 只在财务确认开着时服务端才给（payment-db），没给 = 不算 */
export const 待财务确认 = (x: { 财务看过?: boolean }) => x.财务看过 === false;

/** 当前回款里待财务确认的部分，按币种各写各的；没有 = null */
export function 待确认字(回款们: ReadonlyArray<{ amount: number; currency: string; 财务看过?: boolean }>): string | null {
  const 待 = 回款们.filter(待财务确认);
  return 待.length ? 合计文字(按币种合计(待, (x) => x.amount, (x) => x.currency)) : null;
}
