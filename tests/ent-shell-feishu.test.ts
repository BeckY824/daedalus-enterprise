/**
 * 外壳改版（12-07 用户）：
 *   1. 设置入口从账号菜单拿出来，放左栏账号行正上方（只留一个入口）；手机菜单本来就有「设置」，账号菜单去掉后只剩它
 *   2. 首页开始聊天（当前对话至少一条消息）后右侧指标列不显示，回到空的新对话再显示
 *   3. 外壳配色走 --shell-* 变量，暗黑给同名变量
 * 结构用例读源码文本（不起浏览器），纯函数直接调。
 */
import { 读全局样式 } from "./css-read";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { 显示指标列 } from "@/lib/project/home-cards";

const 读 = (rel: string) => fs.readFileSync(path.resolve(rel), "utf8");
const 壳 = 读("src/components/AppShell.tsx");

describe("显示指标列（纯函数）", () => {
  it("空的新对话摆，有消息就收，不分屏幕宽窄", () => {
    expect(显示指标列({ 驾驶舱: true, 消息数: 0 })).toBe(true);
    expect(显示指标列({ 驾驶舱: true, 消息数: 1 })).toBe(false);
    expect(显示指标列({ 驾驶舱: true, 消息数: 12 })).toBe(false);
  });
  it("不是驾驶舱（右侧窄面板等）永远不摆", () => {
    expect(显示指标列({ 驾驶舱: false, 消息数: 0 })).toBe(false);
    expect(显示指标列({ 驾驶舱: false, 消息数: 3 })).toBe(false);
  });
  it("发出第一句后收起、回到空对话再出现", () => {
    const 序列 = [0, 1, 2, 0].map((n) => 显示指标列({ 驾驶舱: true, 消息数: n }));
    expect(序列).toEqual([true, false, false, true]);
  });
});

describe("设置入口位置（AppShell 结构）", () => {
  const 左栏底 = 壳.slice(壳.indexOf('<div className="rail-foot">'));
  it("左栏有指向 /settings 的「设置」项，且在账号行（rail-account）之前", () => {
    const 设置 = 左栏底.indexOf('href={左栏地址("/settings")}');
    const 账号 = 左栏底.indexOf('<div className="rail-account">');
    expect(设置).toBeGreaterThan(-1);
    expect(账号).toBeGreaterThan(设置);
    expect(左栏底.slice(设置, 账号)).toContain("<b>设置</b>");
    expect(左栏底.slice(设置, 账号)).toContain("rail-item");
  });
  it("在 /settings 上时高亮", () => {
    expect(壳).toMatch(/const 设置亮 = pathname === "\/settings" \|\| pathname\.startsWith\("\/settings\/"\)/);
    expect(左栏底).toContain("设置亮");
  });
  it("账号菜单里没有设置", () => {
    const 菜单 = 壳.slice(壳.indexOf("const userMenu = {"), 壳.indexOf("if (小屏) {"));
    expect(菜单).not.toContain('key: "settings"');
    expect(菜单).not.toContain('key === "settings"');
    expect(菜单).not.toContain("<SettingOutlined");
  });
  it("手机菜单仍有设置（账号菜单去掉后它是手机上唯一的入口）", () => {
    // 12-25 改版：手机菜单的项挪到 RailGroups 的 抽屉项（左栏和手机菜单同一份顺序），外壳照用
    expect(读("src/components/RailGroups.tsx")).toContain('{ key: "/settings", icon: <SettingOutlined />, label: "设置" }');
    expect(壳).toContain("items={抽屉项(nav,");
  });
});

describe("外壳配色变量", () => {
  const 变量们 = ["--shell-rail-bg", "--shell-gap-bg", "--shell-nav-hover", "--shell-nav-on-bg", "--shell-nav-on-fg", "--shell-pane-bg", "--shell-pane-on-bg", "--shell-card-bg", "--shell-card-gap"];
  it("globals.css 都有定义", () => {
    const css = 读全局样式();
    for (const v of 变量们) expect(css, v).toMatch(new RegExp(`${v}:`));
  });
  it("暗黑给了颜色类变量（圆角、间隙沿用）", () => {
    const dark = 读("src/app/dark.css");
    for (const v of 变量们.filter((x) => !/radius|gap$/.test(x) || x === "--shell-gap-bg")) expect(dark, v).toMatch(new RegExp(`${v}:`));
  });
  it("首页指标列不再按宽度保留（HC-5 容器查询已删）", () => {
    expect(读全局样式()).not.toMatch(/@container \(min-width: 1340px\)/);
  });
});
