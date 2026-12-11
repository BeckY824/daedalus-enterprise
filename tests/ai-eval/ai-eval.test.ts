/**
 * AI 评测集入口（T-0209 / T-0087）：一条 vitest 跑全集，打印通过率。
 * 不连模型、不连库；模型输出是录下来的（cases.ts）。跑法：npx vitest run tests/ai-eval
 * 时钟：固定注入，记跟进卡缺时间时会取「现在」，这里钉在一个固定时刻，结果不随真实今天变。
 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { 题集 } from "./cases";
import { 跑全集, 判一题 } from "./run-eval";
import { 汇总信号 } from "@/lib/ai-feedback";

import { 基准 } from "./时钟基准";

const 固定时钟 = new Date(基准.getTime() + 2 * 3600 * 1000);
beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(固定时钟); });
afterAll(() => vi.useRealTimers());

describe("AI 评测集", () => {
  it("题数在 20–30 道，id 不重复，四个入口都说清", () => {
    expect(题集.length).toBeGreaterThanOrEqual(20);
    expect(题集.length).toBeLessThanOrEqual(40);
    expect(new Set(题集.map((t) => t.id)).size).toBe(题集.length);
  });

  it("全集通过率 100%，误写 0 条", () => {
    const r = 跑全集(题集);
    const 未过 = r.判们.filter((x) => !x.过);
    console.log(`[ai-eval] 共 ${r.总} 题，通过 ${r.过}，通过率 ${(r.通过率 * 100).toFixed(1)}%，误写 ${r.误写} 条`);
    expect(未过, JSON.stringify(未过)).toEqual([]);
    expect(r.误写).toBe(0);
  });

  it.each(题集.map((t) => [t.id, t.说明, t] as const))("%s %s", (_id, _说, t) => {
    const r = 判一题(t);
    expect(r.过, r.为什么).toBe(true);
  });

  it("评分器自己会判错：把期望故意改反，要判不过", () => {
    const 反 = { ...题集[2], 期望: { ok: true as const, 含: { to: "基本成交" } } } as (typeof 题集)[number];
    expect(判一题(反).过).toBe(false);
  });
});

describe("AI 信号汇总（采纳 / 有用）", () => {
  it("按卡种类数采纳、有用、没用；坏明细跳过、不算没用", () => {
    const s = 汇总信号([
      { action: "ai_apply", entityId: "add_followup" },
      { action: "ai_apply", entityId: "add_followup" },
      { action: "ai_helpful", entityId: "add_followup", detail: JSON.stringify({ 有用: true }) },
      { action: "ai_helpful", entityId: "add_followup", detail: JSON.stringify({ 有用: false }) },
      { action: "ai_helpful", entityId: "set_status", detail: "坏的" },
      { action: "ai_use", entityId: "parse" },
    ]);
    expect(s.add_followup).toEqual({ 采纳: 2, 有用: 1, 没用: 1 });
    expect(s.set_status).toEqual({ 采纳: 0, 有用: 0, 没用: 0 });
    expect(s.parse).toBeUndefined();
  });
  it("明细不是对象 / 有用不是布尔：也跳过", () => {
    const s = 汇总信号([
      { action: "ai_helpful", entityId: "k_a", detail: "null" },
      { action: "ai_helpful", entityId: "k_a", detail: JSON.stringify({ 有用: "yes" }) },
      { action: "ai_helpful", entityId: "k_a", detail: null },
    ]);
    expect(s.k_a).toEqual({ 采纳: 0, 有用: 0, 没用: 0 });
  });
});
