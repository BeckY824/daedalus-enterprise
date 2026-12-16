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
  expectedSignAt: null, signedAmount: 0, salesOwnerName: "甲", remark: null, createdAt, customerNo: n,
});

describe("客户导出：建档时间", () => {
  it("企业默认模版：表头末尾（编号后）有「建档时间」，每行写到分钟；没有时间留空", () => {
    const { head, body } = 客户导出表([行(1, "2000-03-05T02:30:00.000Z"), 行(2, null)], DEFAULT_BUSINESS);
    const i = head.indexOf("建档时间");
    expect(i).toBe(head.length - 1);
    expect(body[0][i]).toMatch(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    expect(body[1][i]).toBe("");
    expect(body.every((r) => r.length === head.length)).toBe(true);
  });
  it("外贸模版也有这一列", () => {
    const { head, body } = 客户导出表([行(1, "2000-03-05T02:30:00.000Z")], BUSINESS_PRESETS["外贸出口"]);
    expect(head.at(-1)).toBe("建档时间");
    expect(body[0].length).toBe(head.length);
  });
  it("导出 → 导回来：建档时间不并进备注、不当成别的字段，行数不变", () => {
    const { head, body } = 客户导出表([行(1, "2000-03-05T02:30:00.000Z"), 行(2, "2000-04-06T03:00:00.000Z")], DEFAULT_BUSINESS);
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
  it("别家的表（没有「系统 ID」、也没有自家编号）里的「建档时间」照旧并进备注；自家导出（有系统 ID 或 NO. 编号）仍当只读列", () => {
    const 表 = 字段表(DEFAULT_BUSINESS);
    const 导 = (头: string[], 数据: string[][]) => 摊开({ 表头: 头, 数据, 映射: 猜列(头, 表), 字段表: 表, 认得的渠道: new Set() });
    const 别家 = 导(["客户姓名", "手机", "建档时间"], [["张三", "13800000001", "2000-03-05 10:30"]]);
    expect(String(别家[0].值.remark ?? "")).toContain("建档时间");
    const 带系统ID = 导(["客户姓名", "手机", "系统 ID", "建档时间"], [["张三", "13800000001", "abc", "2000-03-05 10:30"]]);
    expect(String(带系统ID[0].值.remark ?? "")).not.toContain("建档时间");
    const 带编号 = 导(["客户姓名", "手机", "客户编号", "建档时间"], [["张三", "13800000001", "NO.00012", "2000-03-05 10:30"]]);
    expect(String(带编号[0].值.remark ?? "")).not.toContain("建档时间");
    // 别家的「客户编号」是人家的号（不是 NO.xxxxx）：不算自家表，建档时间照旧并进备注
    const 别家编号 = 导(["客户姓名", "手机", "客户编号", "建档时间"], [["张三", "13800000001", "A-77", "2000-03-05 10:30"]]);
    expect(String(别家编号[0].值.remark ?? "")).toContain("建档时间");
  });
});
