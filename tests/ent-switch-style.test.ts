/**
 * 开关样式：全站 antd 开关关着的底色走 --toggle-off（开关总览一栏 12-07 已并入「只看开关」筛选，小滑动开关随它去掉）。
 * 样式类的条目钉「写在哪、值是什么」。
 */
import { 读全局样式 } from "./css-read";
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const 读 = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("开关样式", () => {
  it("antd 开关关着用 --toggle-off（明 = --field-line，暗换 --text-faint），不新增色值、不加 !important", () => {
    const css = 读全局样式();
    expect(css).toMatch(/--toggle-off: var\(--field-line\);/);
    expect(css).toMatch(/\.ant-switch:not\(\.ant-switch-checked\) \{ background: var\(--toggle-off\); \}/);
    expect(读("src/app/dark.css")).toMatch(/--toggle-off: var\(--text-faint\);/);
    expect(css).toMatch(/\.ant-switch:not\(\.ant-switch-checked\):not\(\.ant-switch-disabled\):hover \{ background: var\(--field-line-hover\); \}/);
  });
});
