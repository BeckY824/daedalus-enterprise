import { 读全局样式 } from "./css-read";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = 读全局样式();
const dark = readFileSync("src/app/dark.css", "utf8");

/** 外观页明暗三选一：选中项必须有区别于未选中项的底色（深色下 --panel 与页面底同色，不能只靠描边） */
describe("外观选项选中态底色", () => {
  const rule = (sel: string) => css.split("\n").find((l) => l.startsWith(sel)) ?? "";
  it("选中项设了底色且不是 --panel", () => {
    const on = rule(".appr-opt.on {");
    const m = on.match(/background:\s*([^;]+);/);
    expect(m).not.toBeNull();
    expect(m![1].trim()).not.toBe(rule(".appr-opt {").match(/background:\s*([^;]+);/)![1].trim());
  });
  it("所用 token 在深色里有自己的值", () => {
    expect(dark).toMatch(/--brand-bg:\s*#[0-9a-f]{3,8}/i);
  });
});
