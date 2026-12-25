/**
 * 全站分段切换统一成圆角滑块（12-07 用户）：旧的方角按钮组 class 不许再出现；
 * 外槽胶囊、选中白底 + --shadow-card、未选中无白底、选中加粗，样式写死在 globals.css 这一段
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
  it("外槽胶囊、选中白底 + 阴影、未选中无白底", () => {
    expect(段).toMatch(/:is\(\.ant-segmented, \.seg-pill\) \{ border-radius: var\(--r-tag\); \}/);
    expect(段).toMatch(/\.ant-segmented \.ant-segmented-thumb \{ background: var\(--panel\); box-shadow: var\(--shadow-card\); \}/);
    expect(段).toMatch(/\.seg-pill-thumb \{[^}]*background: var\(--panel\); box-shadow: var\(--shadow-card\);/);
    expect(段).toMatch(/\.seg-pill-i \{[^}]*background: none;[^}]*line-height: var\(--lh-none\);/);
    expect(段).toMatch(/\.seg-pill-i\[aria-selected="true"\] \{ color: var\(--ink\); font-weight: var\(--fw-strong\); \}/);
  });
  it("减弱动态时不动画", () => { expect(段).toMatch(/prefers-reduced-motion: reduce\) \{ \.seg-pill-thumb(\[data-ready\])? \{ transition: none; \}/); });
});
