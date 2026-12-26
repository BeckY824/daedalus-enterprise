import { describe, expect, it } from "vitest";
import { 回款比, 回款百分比, 回款比没算话, 选回款分母, 减退款 } from "@/lib/project/payment-pct";

/* 项目金额总览卡的回款%（1217A-179）：分母 = 结算金额优先，没有用合同金额；同币种才算；超过 100% 照实写 */
const 回 = (...n: Array<[number, string]>) => n.map(([amount, currency]) => ({ amount, currency }));

describe("回款%", () => {
  it("同币种照算，保留一位小数，超过 100% 不封顶", () => {
    expect(回款百分比(回([30000, "CNY"], [20000, "CNY"]), { 数: 100000, 币: "CNY" })).toEqual({ 比: 50, 因: null });
    expect(回款百分比(回([1, "CNY"]), { 数: 3, 币: "CNY" }).比).toBe(33.3);
    expect(回款百分比(回([250, "USD"]), { 数: 100, 币: "USD" }).比).toBe(250);
  });
  it("不同币种、混币种：不算", () => {
    expect(回款百分比(回([10, "CNY"]), { 数: 100, 币: "USD" })).toEqual({ 比: null, 因: "币种不同" });
    expect(回款百分比(回([10, "CNY"], [10, "USD"]), { 数: 100, 币: "CNY" })).toEqual({ 比: null, 因: "币种不同" });
  });
  it("没分母 / 没回款：不算", () => {
    expect(回款百分比(回([10, "CNY"]), { 数: null, 币: null }).因).toBe("没有分母");
    expect(回款百分比(回([10, "CNY"]), { 数: 0, 币: "CNY" }).因).toBe("没有分母");
    expect(回款百分比([], { 数: 100, 币: "CNY" }).因).toBe("没有回款");
  });
  it("分母：结算金额填了用结算，没有（空 / 0）用合同金额，都没有就是空", () => {
    expect(选回款分母({ 数: 5, 币: "USD" }, { 数: 9, 币: "CNY" })).toMatchObject({ 数: 5, 币: "USD", 来源: "结算金额" });
    expect(选回款分母({ 数: null, 币: "CNY" }, { 数: 9, 币: "CNY" })).toMatchObject({ 数: 9, 来源: "合同金额" });
    expect(选回款分母({ 数: 0, 币: "CNY" }, { 数: 9, 币: "CNY" })).toMatchObject({ 数: 9, 来源: "合同金额" });
    expect(选回款分母(null, { 数: null, 币: "CNY" })).toMatchObject({ 数: null, 来源: null });
  });
});

/* 12-16 审后：分母口径同订单展示金额含来源（已确认的结算优先，待确认 / 不在订单阶段的不当分母），多币种合同不算 */
describe("回款比（总览卡分母口径）", () => {
  const 合同 = { 数: 80000, 币: "CNY" };
  const 结 = (x: object) => ({ 订单: true, 状态: "已确认", 金额: 100000, 币种: "CNY", ...x });
  it("已确认的结算优先；待确认的不当分母，退回合同金额", () => {
    expect(回款比(回([50000, "CNY"]), { 结算: 结({}), 合同 }).比).toBe(50);
    expect(回款比(回([50000, "CNY"]), { 结算: 结({ 状态: "待确认" }), 合同 }).比).toBe(62.5);
    expect(回款比(回([50000, "CNY"]), { 结算: 结({ 状态: null }), 合同 }).比).toBe(62.5);
  });
  it("不在订单阶段时结算不当分母（库里留着的已确认结算也不用）", () => {
    expect(回款比(回([50000, "CNY"]), { 结算: 结({ 订单: false }), 合同 }).比).toBe(62.5);
  });
  it("结算和合同都没有 = 没有分母（预计成交金额不当分母）", () => {
    expect(回款比(回([1, "CNY"]), { 结算: 结({ 金额: null }), 合同: { 数: null, 币: "CNY" } }).因).toBe("没有分母");
  });
  it("用合同金额时生效合同币种多于 1 种 = 币种不同；用结算金额时不受它影响", () => {
    expect(回款比(回([80000, "CNY"]), { 结算: null, 合同, 合同合计币种数: 2 })).toEqual({ 比: null, 因: "币种不同" });
    expect(回款比(回([80000, "CNY"]), { 结算: null, 合同, 合同合计币种数: 1 }).比).toBe(100);
    expect(回款比(回([50000, "CNY"]), { 结算: 结({}), 合同, 合同合计币种数: 2 }).比).toBe(50);
  });
  it("已确认结算的币种没填：照实说「结算币种没填」，不说都没填", () => {
    const r = 回款比(回([1, "CNY"]), { 结算: 结({ 币种: null }), 合同 });
    expect(r).toEqual({ 比: null, 因: "结算币种没填" });
    expect(回款比没算话.结算币种没填).toBe("结算币种没填，不算回款%");
    expect(回款比没算话.结算币种没填).not.toContain("都没填");
  });
  it("没有回款 = 不算", () => {
    expect(回款比([], { 结算: null, 合同 }).因).toBe("没有回款");
  });
});

describe("减掉已确认的退款", () => {
  const 款 = [{ id: "a", amount: 1000.3, currency: "CNY" }, { id: "b", amount: 100, currency: "USD" }];
  it("按笔减、各币种各减各的；转抵那半笔记在原到账上；找不到原到账的单独记负数", () => {
    const 净 = 减退款(款, [{ paymentId: "a", amount: 0.1, currency: "CNY" }, { paymentId: "a|转抵", amount: 0.2, currency: "CNY" }, { paymentId: "没有", amount: 5, currency: "EUR" }]);
    expect(净.map((x) => [x.amount, x.currency])).toEqual([[1000, "CNY"], [100, "USD"], [-5, "EUR"]]);
  });
  it("没有退款原样返回", () => {
    expect(减退款(款, undefined)).toBe(款);
    expect(减退款(款, [])).toBe(款);
  });
});

describe("退到 0 的外币行不挡回款%", () => {
  it("先付错美元、全退、改付人民币：照算", () => {
    expect(回款百分比(回([0, "USD"], [100, "CNY"]), { 数: 200, 币: "CNY" })).toEqual({ 比: 50, 因: null });
    expect(回款比(回([0, "USD"], [100, "CNY"]), { 结算: null, 合同: { 数: 100, 币: "CNY" } })).toEqual({ 比: 100, 因: null });
  });
  it("全部退到 0 写 0%，不变成「还没有回款」；还有钱的外币照旧币种不同", () => {
    expect(回款百分比(回([0, "USD"]), { 数: 100, 币: "CNY" })).toEqual({ 比: 0, 因: null });
    expect(回款百分比(回([0, "CNY"]), { 数: 100, 币: "CNY" })).toEqual({ 比: 0, 因: null });
    expect(回款百分比(回([1, "USD"], [0, "CNY"]), { 数: 100, 币: "CNY" }).因).toBe("币种不同");
  });
});
