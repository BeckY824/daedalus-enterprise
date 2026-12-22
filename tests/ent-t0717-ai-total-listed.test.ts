/**
 * T-0717（T-0703 3704 实操）：合计覆盖全部 18 个渠道、回答只列了 12 行，合计看着对不上。
 * 修法：工具返回带「共 N 项、已列 M 项」，并把「共 N 个，只列了前 M 个」写成必须说明；合计照旧覆盖全部。
 */
import { describe, it, expect } from "vitest";
import { 合计照抄规则, 指标合计, 渠道合计行 } from "@/lib/agent/answer-totals";

const 十八行 = Array.from({ length: 18 }, (_, i) => ({ value: (i + 1) * 100, currency: "CNY" }));

describe("T-0717 列不全时明说共几个、只列几个", () => {
  it("query_metric：列 12 行、共 18 行，带共 / 已列字段和要说的那句，合计仍是 18 行之和", () => {
    const r = 指标合计("contract_amount", 十八行, 18, 12)!;
    expect(r.共几项).toBe(18);
    expect(r.已列几项).toBe(12);
    expect(String(r.合计说明)).toContain("共 18 个，只列了前 12 个");
    expect(JSON.stringify(r.分币种合计)).toContain(String(十八行.reduce((s, x) => s + x.value, 0)));
  });
  it("列全时不加这句", () => {
    const r = 指标合计("contract_count", 十八行.slice(0, 5), 5, 5)!;
    expect(r.共几项).toBeUndefined();
    expect(String(r.合计说明)).not.toContain("只列了前");
  });
  it("list_channels 合计行：截断时带共 / 已列和要说的那句", () => {
    const 行 = Array.from({ length: 50 }, () => ({ 直接带来: 1, 连转介绍一共: 1, 币种合计: [{ 币种: "CNY", 合计: 10 }] }));
    const r = 渠道合计行(行, { 前: 50, 历史: 0, 共: 60 })!;
    expect(r.共几项).toBe(60);
    expect(r.已列几项).toBe(50);
    expect(String(r.合计说明)).toContain("共 60 个，只列了前 50 个");
  });
  it("提示词规则要求列不全时明说", () => {
    expect(合计照抄规则).toContain("共 N 个，只列了前 M 个");
  });

  it("规则不再断言合计一律是全部；合计覆盖哪些照合计说明说", () => {
    expect(合计照抄规则).not.toContain("仍是全部");
    expect(合计照抄规则).toContain("合计说明");
  });
  it("query_metric 截断：合计说明写明覆盖全部 18 行", () => {
    const r = 指标合计("contract_count", 十八行, 18, 12)!;
    expect(String(r.合计说明)).toContain("覆盖全部 18 个");
  });
  it("list_channels 截断：说明写明只含列出的 50 个，不得出现「全部 60 个」类说法", () => {
    const 行 = Array.from({ length: 50 }, () => ({ 直接带来: 1, 连转介绍一共: 1, 币种合计: [{ 币种: "CNY", 合计: 10 }] }));
    const 话 = String(渠道合计行(行, { 前: 50, 历史: 0, 共: 60 })!.合计说明);
    expect(话).toContain("只含列出的 50 个");
    expect(话).not.toMatch(/全部 ?60/);
    expect(话).not.toContain("覆盖全部");
  });
  it("按月只列最近 12 个月：写月数、不写行数，且合计覆盖全部月份", () => {
    // 15 个月、每月 2 行（币种不同）= 30 行；只列最近 12 个月 = 24 行
    const 月行 = Array.from({ length: 30 }, (_, i) => ({ label: `2000-${String(Math.floor(i / 2) + 1).padStart(2, "0")}`, value: 10, currency: "CNY" }));
    const r = 指标合计("contract_count", 月行, 30, 24, true)!;
    expect(r.共几个月).toBe(15);
    expect(r.已列几个月).toBe(12);
    expect(r.共几项).toBeUndefined();
    expect(r.已列几项).toBeUndefined();
    const 话 = String(r.合计说明);
    expect(话).toContain("共 15 个月，只列了最近 12 个月");
    expect(话).not.toContain("只列了前");
    expect(话).not.toContain("24");
    expect(话).toContain("覆盖全部 15 个月");
    expect(r.合计).toBe(300);
  });
  it("按月没截断（不超过 12 个月）不加这句", () => {
    const 月行 = Array.from({ length: 6 }, (_, i) => ({ label: `2000-0${i + 1}`, value: 10 }));
    const r = 指标合计("contract_count", 月行, 6, 6, true)!;
    expect(r.共几个月).toBeUndefined();
    expect(String(r.合计说明)).not.toContain("只列了");
  });
});
