/** 白色模块（12-07 客户页起）：详情各卡无描边、圆角 = --r-pop、白底 = --shell-card-bg、外层底色 = 左导航底；列表表格的线还在 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = fs.readFileSync(path.join(process.cwd(), "src/app/globals.css"), "utf8");
const 段 = css.slice(css.indexOf("白色模块（12-07"));

describe("白色模块样式", () => {
  it("详情页各卡：白底、无描边、圆角 token、无阴影", () => {
    expect(段).toMatch(/:is\(\.wmod, \.rec-page \.rec-card, \.rec-page \.ant-card, \.proj-wrap \.ant-card\) \{ background: var\(--shell-card-bg\); border: 0; border-radius: var\(--r-pop\); box-shadow: none; \}/);
  });
  it("外层底色 = 导航底色（--shell-gap-bg，左栏 --shell-rail-bg 同它）", () => {
    expect(段).toMatch(/\.shell:has\(:is\(\.rec-page, \.list-wmod\)\) \{ background: var\(--shell-gap-bg\); \}/);
    expect(css).toMatch(/--shell-rail-bg: var\(--shell-gap-bg\)/);
  });
  it("块内标题和内容之间、块与块之间不画线", () => {
    expect(段).toMatch(/\.ant-card \.ant-card-head \{ border-bottom: 0; \}/);
    expect(段).toMatch(/\.rec-page \.rec-sec \{ border-top: 0;/);
  });
  it("列表 / 公海：整块白、表格行线和表头线不动", () => {
    expect(段).toMatch(/\.list\.list-wmod \{[^}]*padding: var\(--wmod-pad\)/);
    expect(段).not.toMatch(/list-wmod[^{]*ant-table-tbody/);
    expect(css).toMatch(/\.list \.ant-table-tbody > tr > td \{ border-bottom-color: var\(--line-soft\); \}/);
  });
});
