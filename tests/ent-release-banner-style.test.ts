/**
 * 1213A 拦截文案四入口（E-1158 ②）：已批准二次新建放行时，撞号面板不能再是红色「拦截」样式。
 * 四个入口（新建客户 / 建档向导 / 新建线索 / 首页 AI 新建）的放行判断、卡头话都出自同一处：
 *   - 判断：contact-format.ts 的 二次新建放行(挂靠)
 *   - 话：查重提示.重复已批准（number-actions 的 查号码内核 用它；撞号面板按同一个判断换样式）
 * 纯函数 + 源码守卫，不连库。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 二次新建放行, 查重提示 } from "@/lib/enterprise/contact-format";

const 根 = path.resolve(__dirname, "..");
const 读 = (f: string) => fs.readFileSync(path.join(根, f), "utf8");

describe("二次新建放行", () => {
  it("已批准且不是同组 = 放行；未批准、同组、没有挂靠 = 不放行", () => {
    expect(二次新建放行({ 二次新建已批准: true })).toBe(true);
    expect(二次新建放行({ 二次新建已批准: true, 同组: { 项目: "某项目" } })).toBe(false);
    expect(二次新建放行({})).toBe(false);
    expect(二次新建放行(null)).toBe(false);
    expect(二次新建放行(undefined)).toBe(false);
  });
  it("放行的卡头话不含「已拦截」", () => {
    expect(查重提示.重复已批准("小甲", "编的客户")).not.toContain("已拦截");
  });
});

describe("四入口同一个函数出话（源码守卫）", () => {
  it("number-actions 的卡头话走 二次新建放行 + 查重提示.重复已批准", () => {
    const s = 读("src/app/(app)/customers/number-actions.ts");
    expect(s).toContain("二次新建放行(挂靠)");
    expect(s).toContain("查重提示.重复已批准");
  });
  it("撞号面板的样式也走 二次新建放行，放行时不再是 error", () => {
    // T-1214 起撞号面板的色由 new-form-state 的 判定表单 定；向导把「二次新建已批准」算进 号放行 交给它
    const s = 读("src/app/(app)/projects/new/ProjectWizard.tsx");
    const 判 = 读("src/app/(app)/projects/new/new-form-state.ts");
    expect(判).toContain("二次新建放行(查.挂靠)");
    expect(判).toMatch(/if \(入\.放行\) return \{ \.\.\.基, 结果: "别人名下", 色: "ok"/);
    expect(s).toContain("企查.挂靠.二次新建已批准)");
    expect(s).toContain("放行: 号放行,");
    expect(s).not.toMatch(/type=\{在公海 \? "warning" : "error"\}/);
  });
  it("首页「+」查重框（DedupeKey）的结果条也走 二次新建放行，放行时不是 error 红条", () => {
    const s = 读("src/app/(app)/dashboard/DedupeKey.tsx");
    expect(s).toContain("二次新建放行(结果.挂靠)");
    expect(s).not.toMatch(/<Alert\s+type="error"/);
  });
});
