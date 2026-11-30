/** 发版固定基准脚本（scripts/bench-pages.mjs）的统计和 --compare 计算，只用 mock 数据，不开浏览器、不连实例 */
import { describe, expect, it } from "vitest";
import { 中位数, 百分位, 汇总, 对比, 对比表 } from "../scripts/bench-pages.mjs";

const 页 = (样本: number[]) => 汇总(样本);
const 结果 = (pages: Record<string, number[]>) => ({ pages: Object.fromEntries(Object.entries(pages).map(([k, v]) => [k, 页(v)])) });

describe("统计", () => {
  it("中位数：奇数取中间、偶数取中间两个均值", () => {
    expect(中位数([5, 1, 3])).toBe(3);
    expect(中位数([4, 1, 3, 2])).toBe(2.5);
  });
  it("P90 最近秩：10 个取第 9 小、15 个取第 14 小", () => {
    expect(百分位([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
    expect(百分位(Array.from({ length: 15 }, (_, i) => i + 1), 0.9)).toBe(14);
  });
  it("汇总：最小 / 最大 / 样本原样留", () => {
    expect(页([30, 10, 20])).toMatchObject({ 中位数: 20, 最小: 10, 最大: 30, 样本: [30, 10, 20] });
  });
});

describe("--compare", () => {
  const 旧 = 结果({ 首页: [100, 100, 100], 订单池: [1000, 1000, 1000], 客户列表: [500, 500, 500], 仅旧页: [1] });
  const 新 = 结果({ 首页: [160, 160, 160], 订单池: [700, 700, 700], 客户列表: [510, 510, 510], 仅新页: [1] });

  it("差 = 新 - 旧；超过毫秒和百分比阈值标变慢 / 变快，否则持平", () => {
    const r = 对比(旧, 新, { 毫秒: 50, 百分比: 10 });
    expect(r.首页).toMatchObject({ 中位数差: 60, P90差: 60, 判: "变慢" });
    expect(r.订单池).toMatchObject({ 中位数差: -300, P90差: -300, 判: "变快" });
    expect(r.客户列表).toMatchObject({ 中位数差: 10, 判: "持平" });
  });
  it("只一边有的页单列，不算差", () => {
    const r = 对比(旧, 新);
    expect(r.仅旧页.判).toBe("仅旧");
    expect(r.仅新页.判).toBe("仅新");
  });
  it("毫秒够了但百分比不够（大页小抖动）不标", () => {
    const r = 对比(结果({ 大页: [2000] }), 结果({ 大页: [2080] }), { 毫秒: 50, 百分比: 10 });
    expect(r.大页.判).toBe("持平");
  });
  it("中位数持平但 P90 变慢（尾巴变长）也标变慢", () => {
    const 旧2 = 结果({ 页: [100, 100, 100, 100, 100, 100, 100, 100, 100, 110] });
    const 新2 = 结果({ 页: [100, 100, 100, 100, 100, 100, 100, 100, 400, 400] });
    const r = 对比(旧2, 新2);
    expect(r.页.中位数差).toBe(0);
    expect(r.页.判).toBe("变慢");
  });
  it("表里变慢 / 变快加粗", () => {
    const 表 = 对比表(对比(旧, 新));
    expect(表).toContain("**变慢**");
    expect(表).toContain("**变快**");
    expect(表).toContain("| 首页 | 100→160 | +60 |");
  });
});
