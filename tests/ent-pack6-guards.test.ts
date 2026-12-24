/**
 * 1211A UI 包 6 守卫：设置搜索「数据统计起算日」落点照实际所在；设置跳转对齐不只看屏外；
 * 看板卡创建人只读时 aria-label 不带金额。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { 注册表按id } from "@/lib/enterprise/settings-registry";

const 读 = (p: string) => readFileSync(p, "utf8");

describe("UI 包 6", () => {
  it("数据统计起算日（卡在 OrgTab）落点是 成员与部门，不是线索分配", () => {
    expect(注册表按id.get("org.stats_start")?.newSection).toBe("成员与部门 › 成员与部门");
    expect(注册表按id.get("org.act.statsstartrow1")?.newSection).toBe("成员与部门 › 成员与部门");
    expect(读("src/app/(app)/settings/OrgTab.tsx")).toContain("<StatsStartRow");
  });
  it("设置跳转：目标行偏离居中超过 1/4 屏高也拉回，找到后补对齐", () => {
    const s = 读("src/app/(app)/settings/SettingsView.tsx");
    expect(s).toContain("偏 > window.innerHeight / 4");
    expect(s).toContain("[400, 900, 1600].forEach((t) => 隔(t, () => 对齐(\"instant\")))");
  });
  it("看板卡创建人只读 / 金额遮着：aria-label 写「金额不可见」，不拼金额", () => {
    expect(读("src/app/(app)/projects/ProjectsView.tsx")).toContain('r.创建人只读 || r.金额遮 ? "，金额不可见" :');
  });
  it("渠道抽屉：录投入展开时 Esc 挂 window、Drawer 自带 keyboard 让位", () => {
    const s = 读("src/app/(app)/channels/ChannelDrawer.tsx");
    expect(s).toContain("keyboard={!录}");
    expect(s).toContain('window.addEventListener("keydown", 按, true)');
  });
});
