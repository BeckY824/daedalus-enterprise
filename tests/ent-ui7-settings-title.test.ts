import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { 读全局样式 } from "./css-read";

// 12-16 提前三处界面小修的源码守卫（U-08 ②、U-15 ①⑥ 与旧链接）。度量类（真实宽度、截断）以 PR CI 的界面用例和 3703 实操为准
const 读 = (p: string) => readFileSync(p, "utf8");
const css = 读全局样式();
const 设置 = "src/app/(app)/settings/";

describe("U-08 ② 项目详情右栏卡头标题不挤", () => {
  it("标题不收缩、不省略，图标组可折行", () => {
    expect(css).toMatch(/\.cd-side > \.proj-fold > \.proj-info > \.ant-card-head > \.ant-card-head-wrapper > \.ant-card-head-title \{[^}]*flex: 0 0 auto[^}]*overflow: visible/);
    expect(css).toMatch(/\.cd-side > \.proj-fold > \.proj-info > \.ant-card-head > \.ant-card-head-wrapper \{[^}]*flex-wrap: wrap/);
  });
});

describe("U-15 设置页", () => {
  it("目录组按钮不再带 on（只有当前子项铺底），当前组靠 aria-current 加粗", () => {
    const v = 读(设置 + "SettingsView.tsx");
    expect(v).toMatch(/className="set-nav-i set-nav-grp"/);
    expect(v).not.toMatch(/set-nav-grp\$\{/);
    expect(css).toMatch(/\.set-nav-grp\[aria-current="true"\] b \{/);
  });
  it("段标题已写的「我能做什么」「全公司规则」「授权信息」，栏里不再写第二遍", () => {
    const id = 读(设置 + "IdentityTabs.tsx");
    expect(id).not.toMatch(/<b>我能做什么<\/b>/);
    expect(id).not.toMatch(/<b>全公司规则<\/b>/);
    expect(读(设置 + "LicenseTab.tsx")).not.toMatch(/<Card title="授权信息"/);
  });
  it("旧链接 ?tab=switches 没有段时，落到功能开关卡所在的段（落 不为空才会滚）", () => {
    const v = 读(设置 + "SettingsView.tsx");
    expect(v).toMatch(/const 落 = 点\?\.段 \?\? \(点\?\.只开关 \? 注册表按id\.get\("org\.switch\.market_judge"\)\?\.段 \?\? null : null\)/);
  });
});
