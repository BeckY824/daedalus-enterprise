import { readFileSync } from "node:fs";
/** 白色模块（12-07 客户页起）：详情各卡无描边、圆角 = --r-pop、白底 = --shell-card-bg、外层底色 = 左导航底；列表表格的线还在 */
import { 读全局样式 } from "./css-read";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const css = 读全局样式();
const 段 = css.slice(css.indexOf("白色模块（12-07"));

describe("白色模块样式", () => {
  it("详情页：整页一块白壳，里面的卡纸色底淡细线；别的模块是白玻璃、套着的去框", () => {
    // 12-25 改版第 15 条（19-shell-1207.css 里写着）：客户详情从各卡各白，改成一块白壳装页头和三栏
    // 12-26 用户：大底半透、模块用白玻璃（--glass 底 + --glass-line 细边），不框套框
    expect(段).toMatch(/:is\(\.wmod, \.proj-wrap \.ant-card\) \{ background: var\(--glass\); border: 1px solid var\(--glass-line\); border-radius: var\(--r-card\); box-shadow: var\(--glass-shadow\); \}/);
    expect(段).toMatch(/\.wmod \.wmod \{ background: transparent; border: 0; box-shadow: none; \}/);
    expect(段).toMatch(/\.shell:has\(\.rec-page\) > \.main \{[^}]*background: var\(--shell-card-bg\);/);
    expect(段).toMatch(/\.ant-card\) \{ background: var\(--panel\); border: 1px solid var\(--line-soft\); border-radius: var\(--r-inner\); box-shadow: none; \}/);
  });
  it("左栏不另铺底：透明、不加模糊；设置页页头和目录同一个底（12-25 用户：有色差就像一个方框）", () => {
    const 读 = (f: string) => readFileSync(f, "utf8");
    expect(读("src/app/styles/01-tokens.css")).toMatch(/--shell-rail-bg: transparent/);
    expect(读("src/app/styles/19-shell-1207.css").match(/:root:root \.rail \{[^}]*\}/)?.[0]).not.toMatch(/backdrop-filter/);
    expect(读("src/app/(app)/settings/settings-frame.css")).toMatch(/\.set-frame > \.set-top, \.set-frame \.set-nav \{ background: var\(--shell-rail-bg\)/);
  });
  it("外层底色 = 导航底色（--shell-gap-bg，左栏 --shell-rail-bg 同它）", () => {
    expect(段).toMatch(/\.shell:has\(:is\(\.rec-page, \.list-wmod, \.wmod-page\)\) \{ background: var\(--shell-gap-bg\); \}/);
    expect(css).not.toMatch(/data-surface/);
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
