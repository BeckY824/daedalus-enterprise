import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { 读全局样式 } from "./css-read";
import { 落点 } from "@/lib/enterprise/settings-groups";

// 12-16 提前设置页小修的源码守卫（U-15 ①⑥ 与旧链接）。度量类（真实宽度、截断）以 PR CI 的界面用例和 3703 实操为准
const 读 = (p: string) => readFileSync(p, "utf8");
const css = 读全局样式();
const 设置 = "src/app/(app)/settings/";

describe("页头里的实际信息照旧明写，不收进问号（12-25 对线上修）", () => {
  it.each([
    ["能力矩阵（几月、几位）", "src/app/(app)/skill-score/page.tsx", "能力矩阵"],
    ["销售管理工作台（人数、规则条数）", "src/packs/coach/ui/coach-desk/CoachDeskView.tsx", "销售管理工作台"],
    ["设置（本人身份）", 设置 + "SettingsView.tsx", "设置"],
  ])("%s", (_名, 文件, 标题) => {
    expect(读(文件)).toContain(`<PageHead 副题明写 title="${标题}"`);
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
  it("旧链接 ?tab=switches 落到功能开关卡所在的段（落 不为空才会滚）", () => {
    // T-1106 起功能开关自成一组一段，落点直接给出段，不再要「只给了组、再补段」那一手
    expect(落点("switches", ["profile", "members", "switches"])).toEqual({ 组: "switches", 段: "switches" });
    const v = 读(设置 + "SettingsView.tsx");
    expect(v).toContain("const 落 = 点?.段 ?? null;");
    expect(v).toContain("if (落) 跳到(落);");
  });
});
