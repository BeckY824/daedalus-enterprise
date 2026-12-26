import { 读全局样式 } from "./css-read";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { 算可见列 } from "@/lib/list-select";

/* 渠道页 1208-h 守卫：静态扫源码 / 样式，不依赖浏览器 */
const css = 读全局样式();
const dash = readFileSync("src/app/(app)/channels/ChannelDash.tsx", "utf8");
const view = readFileSync("src/app/(app)/channels/ChannelsView.tsx", "utf8");

describe("渠道页 1208-h", () => {
  it("Modal 内容区和 Drawer 面板用实底，不用半透明 glass", () => {
    const 块 = css.match(/:root:root :is\(\.ant-modal \.ant-modal-container[^{]*\{[^}]*\}/);
    expect(块?.[0]).toBeTruthy();
    expect(块![0]).toContain("background: var(--pop-bg)");
    expect(块![0]).not.toMatch(/glass|color-mix|rgba|transparent/);
    expect(块![0]).toContain(".ant-drawer-content-wrapper");
    // 全站没有哪条 Modal / Drawer 规则把背景写成 glass
    for (const m of css.matchAll(/([^{}]*\.ant-(?:modal|drawer)[^{}]*)\{([^}]*)\}/g)) {
      if (/background:[^;]*(sc-glass|backdrop)/.test(m[2])) throw new Error(`弹窗 / 抽屉用了半透明背景：${m[1].trim()}`);
    }
  });
  it("六个数走公用数字条，格子能收窄、数字不撑破（UI-1226 丁二）", () => {
    expect(css).toMatch(/\.kit-metric \{[^}]*min-width: 0;/);
    expect(css).toMatch(/\.kit-metric-v \{[^}]*max-width: 100%;[^}]*overflow-wrap: anywhere/);
    expect(dash).toContain("<MetricStrip 项={指标}");
    expect(dash.match(/testid: "chan-k-/g)?.length).toBe(6);
  });
  it("TOP5 卡片永远只渲染 榜最多 条，完整排行进弹层", () => {
    expect(dash).toMatch(/榜摆 = k\.榜\.slice\(0, 榜最多\)/);
    expect(dash).toContain("<Modal");
    expect(dash).not.toMatch(/榜全开 && 榜能展开 \? k\.榜/);
  });
  it("漏斗只有 总线索 / 商机 / 订单 三层，MQL 是从属行", () => {
    const 漏斗 = dash.slice(dash.indexOf("const 漏斗 = ["), dash.indexOf("const 预警头数"));
    expect(漏斗).not.toContain("有效线索");
    expect(漏斗.match(/名: "/g)?.length).toBe(3);
    expect(dash).toContain("chan-dash-fun-sub");
  });
  it("按子渠道默认 9 列以外的统计列默认收进「列」菜单", () => {
    for (const 名 of ["有效线索", "线索转商机", "商机转订单"]) expect(view).toMatch(new RegExp(`\\.\\.\\.[^\\n]*\\("${名}"[^\\n]*默认: false`));
    expect(view).toMatch(/key: `产出比\$\{k\}`[^\n]*默认: false/);
  });
  it("没存过列设置按默认；存过的不被覆盖", () => {
    const 列 = [{ 键: "a", 默认显示: true }, { 键: "b", 默认显示: false }, { 键: "c", 默认显示: true }];
    expect(算可见列(列, null)).toEqual(["a", "c"]);
    expect(算可见列(列, ["b", "a", "-c"])).toEqual(["b", "a"]);
  });
});
