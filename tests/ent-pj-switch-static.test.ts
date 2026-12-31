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
    // 手机上有一层看不见的点击区（T-1800，只有 content / position / inset）；凡是画得出东西的都算光圈
    const 只撑点击区 = (体: string) => 体.split(";").map((x) => x.split(":")[0].trim()).filter(Boolean).every((x) => ["content", "position", "inset"].includes(x));
    expect(全.filter((r) => /\.cd-pj-(pill|one)(?![\w-])[^,]*::after/.test(r.选择器) && !只撑点击区(r.体)), "切换条上不许有 ::after 光圈").toEqual([]);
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
  // 依据：用户 12-25 去灰、12-26「蓝只给主按钮、当前页签短线」：切换条不铺槽底，选中项是字下一条短蓝线
  it("外槽 3px 内边距、不画框不铺底；选中项直角、字下 18×2 短蓝线", () => {
    const 槽 = 全.find((r) => /\.cd-pj > \.cd-pj-pills$/.test(r.选择器) && /border/.test(r.体)); // 底样式那条；手机宽另有一条只加高点击区
    expect(槽?.体).toMatch(/padding:\s*3px/);
    expect(槽?.体).toMatch(/border:\s*0/);
    expect(槽?.体).not.toMatch(/background/);
    const 项 = 全.find((r) => /\.cd-pj-pills > \.cd-pj-pill$/.test(r.选择器));
    expect(项?.体).toMatch(/border-radius:\s*var\(--r-seg-in\)/);
    expect(项?.体).toMatch(/background:\s*none/);
    const 选 = 全.find((r) => /\.cd-pj-pills > \.cd-pj-pill\.on$/.test(r.选择器));
    expect(选?.体).toMatch(/border-radius:\s*0;/);
    expect(选?.体).toMatch(/background:\s*var\(--tab-mark\)/);
    expect(globals).toMatch(/--tab-mark:\s*linear-gradient\(var\(--brand\), var\(--brand\)\) center bottom \/ 18px 2px no-repeat;/);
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
