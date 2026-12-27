import { 读全局样式 } from "./css-read";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = 读全局样式();
const dark = readFileSync("src/app/dark.css", "utf8");

/** 外观页明暗三选一：选中项靠淡蓝底 + 对勾认出来，不描边（用户 12-26；深色下底色要有自己的值） */
describe("外观选项选中态", () => {
  const rule = (sel: string) => css.split("\n").find((l) => l.startsWith(sel)) ?? "";
  it("选中项铺 --sel-bg、带对勾、不描边", () => {
    expect(rule(".appr-opt.on {")).toContain("background: var(--sel-bg)");
    expect(rule(".appr-opt.on {")).not.toMatch(/box-shadow/);
    expect(rule(".appr-opt.on::after")).toMatch(/content: "";.*background: var\(--brand-deep\);.*-webkit-mask: url\(/);
  });
  it("底色所用 token 在深色里有自己的值", () => {
    expect(dark).toMatch(/--shell-pane-on-bg:\s*rgb\(/);
  });
});
