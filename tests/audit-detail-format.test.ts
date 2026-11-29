import { describe, it, expect } from "vitest";
import { 明细文字 } from "@/lib/audit-detail";
import { 金额 } from "@/lib/currency";

describe("操作记录明细显示层（11-29）", () => {
  it("对象逐键一行，无花括号 / 引号；金额键按币种格式，别的数值不动", () => {
    const t = 明细文字(JSON.stringify({ 清掉条数: 2, 清掉金额合计: 8000, 币种: "CNY" }));
    expect(t.split("\n")).toEqual(["清掉条数：2", `清掉金额合计：${金额(8000, "CNY")}`, "币种：CNY"]);
    expect(t).not.toMatch(/[{}"]/);
  });
  it("没有币种键保留原数字；USD 用美元", () => {
    expect(明细文字('{"金额":5}')).toBe("金额：5");
    expect(明细文字('{"金额":5,"币种":"USD"}')).toContain(`金额：${金额(5, "USD")}`);
  });
  it("数组用「、」连，嵌套对象内联无花括号，顶层数组一元素一行", () => {
    expect(明细文字('{"字段":["备注","电话"],"范围":{"状态":"进行中","数量":3}}')).toBe("字段：备注、电话\n范围：状态：进行中，数量：3");
    const t = 明细文字('[{"字段":"备注","原值":"旧","新值":"新"}]');
    expect(t).toBe("字段：备注，原值：旧，新值：新");
    expect(t).not.toMatch(/[{}[\]"]/);
  });
  it("空对象显示「—」；空 / 非法 JSON 不崩，原文照旧", () => {
    expect(明细文字("{}")).toBe("—");
    expect(明细文字(null)).toBe("");
    expect(明细文字("{坏")).toBe("{坏");
    expect(明细文字("纯文字")).toBe("纯文字");
  });
});
