/**
 * 12-08 J 静态守卫：项目切换器选中态不许再画 2px 蓝描边 / 双圈；空态主按钮不许是虚线框；统计条选中格不许 inset 双框。
 * （.cd-pj-pill.on 上的 2px 只允许出现在 focus-visible 之外也不允许——落地闪一下的光圈在 ::after 上、不在 .on 上。）
 */
import { describe, it, expect } from "vitest";
import { globals, 去注释 } from "./css-read";

const 规则们 = (css: string) => [...去注释(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ 选择器: m[1].trim(), 体: m[2] }));

describe("J 项目切换器 / 空态 / 统计条", () => {
  const 全 = 规则们(globals);
  it(".cd-pj-pill.on 的任何规则都不含 2px solid / 2px 描边影 / outline", () => {
    const 命中 = 全.filter((r) => /\.cd-pj-pill\.on(?![\w-])/.test(r.选择器) && !/::after/.test(r.选择器));
    expect(命中.length).toBeGreaterThan(0);
    for (const r of 命中) {
      expect(r.体, r.选择器).not.toMatch(/2px solid|0 0 0 2px|outline\s*:\s*[^;]*2px/);
      expect(r.体, r.选择器).not.toMatch(/border(-color)?\s*:\s*[^;]*var\(--brand\)/);
    }
  });
  it("1214A：项目切换条不画落地光圈、不画焦点框（只留白滑块）", () => {
    expect(全.filter((r) => /\.cd-pj-(pill|one)(?![\w-])[^,]*::after/.test(r.选择器)), "切换条上不许有 ::after 光圈").toEqual([]);
    const 焦 = 全.filter((r) => /\.cd-pj-pill:focus(-visible)?(?![\w-])/.test(r.选择器));
    expect(焦.length).toBeGreaterThan(0);
    for (const r of 焦) {
      expect(r.体, r.选择器).toMatch(/outline:\s*none/);
      expect(r.体, r.选择器).not.toMatch(/var\(--brand\)|var\(--line|var\(--field-line/);
    }
  });
  it("1214A：设置「外观」选中项没有蓝描边 / 蓝影，焦点框不画", () => {
    const 项 = 全.filter((r) => /\.appr-opt(\.on|:focus|:focus-visible)(?![\w-])/.test(r.选择器) && !/::after/.test(r.选择器));
    expect(项.length).toBeGreaterThan(0);
    for (const r of 项) {
      expect(r.体, r.选择器).not.toMatch(/border(-color)?\s*:\s*[^;]*var\(--brand\)|box-shadow\s*:\s*[^;]*var\(--brand\)|outline\s*:\s*[^;]*var\(--brand\)/);
    }
    expect(项.some((r) => /:focus-visible/.test(r.选择器) && /outline:\s*none/.test(r.体))).toBe(true);
  });
  it("外槽 3px 内边距 + --r-seg 圆角，选中项 --r-seg-in 圆角", () => {
    const 槽 = 全.find((r) => /\.cd-pj > \.cd-pj-pills$/.test(r.选择器) && /--r-seg/.test(r.体));
    expect(槽?.体).toMatch(/padding:\s*3px/);
    expect(全.some((r) => /\.cd-pj-pills > \.cd-pj-pill$/.test(r.选择器) && /--r-seg-in/.test(r.体))).toBe(true);
    expect(globals).toMatch(/--r-seg:\s*12px/);
    expect(globals).toMatch(/--r-seg-in:\s*9px/);
  });
  it("空态主按钮不是虚线框", () => {
    const 命中 = 全.filter((r) => /\.cd-empty-card .cd-add-big(?!:)/.test(r.选择器));
    expect(命中.length).toBeGreaterThan(0);
    for (const r of 命中) expect(r.体).not.toMatch(/dashed/);
  });
  // 依据：用户 12-25 一轮审看，任务页四张卡换成公用数字条，选中项带 data-on
  it("统计条选中格没有 inset 双框", () => {
    const 命中 = 全.filter((r) => /\.kit-metric\[data-on\]/.test(r.选择器) && !/::after/.test(r.选择器));
    expect(命中.length).toBeGreaterThan(0);
    for (const r of 命中) expect(r.体, r.选择器).not.toMatch(/inset/);
  });
});
