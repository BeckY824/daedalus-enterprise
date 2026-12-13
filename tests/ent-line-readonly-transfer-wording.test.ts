/**
 * 1213A 条线总管理看「本线、非自己下属」的客户详情：只读但能转让，文案不再说「不能转」。
 * 三种：能转（本线非下属）→「只能看，不能改；可以转让」；别线 → 原话（不能转）；虚线下属 → 虚线原话。
 * 没有日期相关逻辑。
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { 只读横幅, 只读能转话 } from "@/lib/enterprise/readonly-reason";
import { 虚线只读话, 条线只读话 } from "@/lib/enterprise/visibility";

describe("详情只读文案：能不能转分开说", () => {
  it("能转（本线非下属）：横幅说「可以转让」，不再写不能转", () => {
    const x = 只读横幅("本线", "甲", "客户", 条线只读话, true);
    expect(x.说明).toBe(`${只读能转话}。要改请找负责人或总管理`);
    expect(只读能转话).toBe("只能看，不能改；可以转让");
    expect(x.标题 + x.说明).not.toContain("不能转");
  });
  it("别线（判不出原因 / 本线但不能转）：原话不动，仍写不能转", () => {
    expect(只读横幅("本线", "甲", "客户", 条线只读话).说明).toBe("只能看，不能改、不能转。要改请找负责人或总管理");
    expect(只读横幅(null, "甲", "客户", 条线只读话, false).说明).toContain(条线只读话);
  });
  it("虚线下属：原话不动", () => {
    expect(只读横幅("虚线", "甲", "客户", 虚线只读话)).toEqual({ 标题: "虚线下属 甲 的客户 · 只能看", 说明: `${虚线只读话}。要改请找他的直属上级或总管理` });
  });
  it("客户页：只读能转时只读话和横幅都用同一个判定结果", () => {
    const 页 = readFileSync("src/app/(app)/customers/[id]/page.tsx", "utf8");
    expect(页).toContain("if (只读能转) return 只读能转话;");
    expect(页).toMatch(/await 只读话\(defaultClient\), 只读能转\)/);
    expect(页).toContain("只读能转让={只读能转}");
  });
});
