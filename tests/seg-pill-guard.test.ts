/**
 * 全站分段切换统一成圆角滑块（12-07 用户）：旧的方角按钮组 class 不许再出现；
 * 没有外槽、选中加粗 + 字下短蓝线（--tab-mark，12-26 去灰），样式写死在 globals.css 这一段
 */
import { 读全局样式 } from "./css-read";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const 源 = path.join(process.cwd(), "src");
function 走(dir: string, f: (p: string) => void) {
  for (const n of fs.readdirSync(dir)) {
    const p = path.join(dir, n);
    if (fs.statSync(p).isDirectory()) { if (n !== "generated") 走(p, f); } else f(p);
  }
}
const 旧 = [/\bnotice-tab\b/, /\broster-tab\b/, /\.hist-seg button/, /optionType="button"/, /\bRadio\.Button\b/];
const 里: string[] = [];
走(源, (p) => {
  if (!/\.(tsx?|css)$/.test(p)) return;
  const s = fs.readFileSync(p, "utf8");
  for (const r of 旧) if (r.test(s)) 里.push(`${path.relative(源, p)} ${r}`);
});
const css = 读全局样式();
const 段 = css.slice(css.indexOf("圆角滑块分段切换（12-07"));

describe("圆角滑块分段切换", () => {
  it("旧样式不许再出现", () => { expect(里).toEqual([]); });
  it("没有外槽、选中格字下一条蓝线、不浮白块（12-26 用户：灰底圆框里带字不好看）", () => {
    expect(段).toMatch(/:root:root \.ant-segmented \{ padding: 2px 0; background: none; \}/);
    expect(段).toMatch(/\.ant-segmented :is\(\.ant-segmented-thumb, \.ant-segmented-item-selected\) \{ border-radius: 0; background: var\(--tab-mark\); box-shadow: none; \}/);
    expect(段).toMatch(/\.seg-pill-thumb \{[^}]*background: var\(--tab-mark\);/);
    expect(段.match(/\n\.seg-pill \{[^}]*\}/)![0]).not.toContain("background");
    expect(段).toMatch(/\.seg-pill-i \{[^}]*background: none;[^}]*line-height: var\(--lh-none\);/);
    expect(段).toMatch(/\.seg-pill-i\[aria-selected="true"\] \{ color: var\(--ink\); font-weight: var\(--fw-strong\); \}/);
  });
  it("减弱动态时不动画", () => { expect(段).toMatch(/prefers-reduced-motion: reduce\) \{ \.seg-pill-thumb(\[data-ready\])? \{ transition: none; \}/); });
});
