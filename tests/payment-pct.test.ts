import { describe, expect, it } from "vitest";
import { 回款百分比, 选回款分母 } from "@/lib/project/payment-pct";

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
