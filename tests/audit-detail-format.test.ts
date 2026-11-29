import { describe, it, expect } from "vitest";
import { 明细文字 } from "@/lib/audit-detail";
import { 金额 } from "@/lib/currency";

describe("操作记录明细显示层（11-29）", () => {
  it("键名含「金额」的数值按金额格式显示，别的数值不动", () => {
    const o = JSON.parse(明细文字(JSON.stringify({ 清掉条数: 2, 清掉金额合计: 8000, 币种: "CNY" })));
    expect(o.清掉金额合计).toBe(金额(8000, "CNY"));
    expect(o.清掉条数).toBe(2);
  });
  it("没有币种按 CNY；USD 用美元", () => {
    expect(JSON.parse(明细文字('{"金额":5}')).金额).toBe(金额(5, "CNY"));
    expect(JSON.parse(明细文字('{"金额":5,"币种":"USD"}')).金额).toBe(金额(5, "USD"));
  });
  it("空 / 非法 JSON 不崩", () => {
    expect(明细文字(null)).toBe("");
    expect(明细文字("{坏")).toBe("{坏");
  });
});
