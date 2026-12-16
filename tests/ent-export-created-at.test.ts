/**
 * 客户导出加「建档时间」一列（E-1196 回信第 3 条：导出不截、加一列建档时间）。
 * 只读列：导回来不改建档时间、也不并进备注；导出行数不随起算日变（导出取数不碰起算条件）。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { 摊开 } from "@/lib/import/plan";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { 客户导出表, type 导出行 } from "@/app/(app)/customers/export-table";
import { DEFAULT_BUSINESS, BUSINESS_PRESETS } from "@/lib/business-config";

const 行 = (n: number, createdAt: string | null): 导出行 => ({
  name: `客户${n}`, phone: `1380000000${n}`, school: null, major: null, grade: null, followStatus: "未跟进", decisionStatus: "未决策",
  expectedSignAt: null, signedAmount: 0, salesOwnerName: "甲", remark: null, createdAt,
});

describe("客户导出：建档时间", () => {
  it("企业默认模版：表头末尾（编号后）有「建档时间」，每行写到分钟；没有时间留空", () => {
    const { head, body } = 客户导出表([行(1, "2026-03-05T02:30:00.000Z"), 行(2, null)], DEFAULT_BUSINESS);
    const i = head.indexOf("建档时间");
    expect(i).toBe(head.length - 1);
    expect(body[0][i]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(body[1][i]).toBe("");
    expect(body.every((r) => r.length === head.length)).toBe(true);
  });
  it("外贸模版也有这一列", () => {
    const { head, body } = 客户导出表([行(1, "2026-03-05T02:30:00.000Z")], BUSINESS_PRESETS["外贸出口"]);
    expect(head.at(-1)).toBe("建档时间");
    expect(body[0].length).toBe(head.length);
  });
  it("导出 → 导回来：建档时间不并进备注、不当成别的字段，行数不变", () => {
    const { head, body } = 客户导出表([行(1, "2026-03-05T02:30:00.000Z"), 行(2, "2026-04-06T03:00:00.000Z")], DEFAULT_BUSINESS);
    const 表 = 字段表(DEFAULT_BUSINESS);
    const 映射 = 猜列(head, 表);
    expect(映射[head.indexOf("建档时间")]).toBeFalsy();
    const 回来 = 摊开({ 表头: head, 数据: body, 映射, 字段表: 表, 认得的渠道: new Set() });
    expect(回来).toHaveLength(2);
    for (const r of 回来) {
      expect(r.值).not.toHaveProperty("createdAt");
      expect(String(r.值.remark ?? "")).not.toContain("建档时间");
      expect(String(r.值.remark ?? "")).not.toMatch(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}/);
    }
  });
  it("导出取数不带起算条件：行数不随起算日变", () => {
    const src = readFileSync("src/app/(app)/customers/export-action.ts", "utf8");
    expect(src).not.toMatch(/stats-start|起算条件|起算时刻/);
    expect(src).toContain("createdAt: true");
  });
});
