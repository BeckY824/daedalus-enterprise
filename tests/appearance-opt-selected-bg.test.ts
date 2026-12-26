import { 读全局样式 } from "./css-read";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = 读全局样式();
const dark = readFileSync("src/app/dark.css", "utf8");

/** 外观页明暗三选一：选中项靠描边环 + 对勾认出来，不铺底（用户 12-25；深色下描边色也要有自己的值） */
describe("外观选项选中态", () => {
  const rule = (sel: string) => css.split("\n").find((l) => l.startsWith(sel)) ?? "";
  it("选中项画 --ring-select、带对勾、不铺底", () => {
    expect(rule(".appr-opt.on {")).toContain("box-shadow: var(--ring-select)");
    expect(rule(".appr-opt.on {")).not.toMatch(/background/);
    expect(rule(".appr-opt.on::after")).toMatch(/content: "";.*background: var\(--brand-deep\);.*-webkit-mask: url\(/);
  });
  it("描边所用 token 在深色里有自己的值", () => {
    expect(dark).toMatch(/--brand-line:\s*#[0-9a-f]{3,8}/i);
  });
});
