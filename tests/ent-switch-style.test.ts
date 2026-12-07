/**
 * 开关样式：全站 antd 开关关着的底色走 --toggle-off；设置「开关总览」二值开关画成小滑动开关。
 * 样式类的条目钉「写在哪、值是什么」。
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const 读 = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("开关样式", () => {
  it("antd 开关关着用 --toggle-off（明 = --field-line，暗换 --text-faint），不新增色值、不加 !important", () => {
    const css = 读("src/app/globals.css");
    expect(css).toMatch(/--toggle-off: var\(--field-line\);/);
    expect(css).toMatch(/\.ant-switch:not\(\.ant-switch-checked\) \{ background: var\(--toggle-off\); \}/);
    expect(读("src/app/dark.css")).toMatch(/--toggle-off: var\(--text-faint\);/);
    expect(css).toMatch(/\.ant-switch:not\(\.ant-switch-checked\):not\(\.ant-switch-disabled\):hover \{ background: var\(--field-line-hover\); \}/);
  });
  it("总览行用小滑动开关、不写「开 / 关」，开着是品牌色", () => {
    const tsx = 读("src/app/(app)/settings/SwitchesTab.tsx");
    expect(tsx).toMatch(/className=\{`sw-mini\$\{开着\(s\.k\) \? " is-on" : ""\}`\}/);
    const css = 读("src/app/(app)/settings/settings.css");
    expect(css).toMatch(/\.sw-mini \{[^}]*background: var\(--toggle-off\)/);
    expect(css).not.toMatch(/\.sw-mini::after \{[^}]*rgba\(/);
    expect(tsx).toMatch(/: !值 \? null/);
    expect(css).toMatch(/\.sw-mini\.is-on \{ background: var\(--brand\); \}/);
  });
});
