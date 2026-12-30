import { 读全局样式 } from "./css-read";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 防回退：「提成待判定」行带按钮组，.pd-cm-row 默认 nowrap，390 宽说明被挤成 4–5 行；要允许换行让按钮另起一行
const css = 读全局样式();
const tsx = readFileSync("src/packs/finance/ui/projects/id/ProjectCommission.tsx", "utf8");

describe("提成待判定行", () => {
  it("行带 pd-cm-pending，按钮组带 pd-cm-pending-act，CSS 里该行 wrap", () => {
    expect(tsx).toMatch(/className="pd-cm-row pd-cm-pending" data-testid="commission-pending"/);
    expect(tsx).toMatch(/<Space size=\{4\} className="pd-cm-pending-act">/);
    expect(css).toMatch(/\.pd-cm-row\.pd-cm-pending \{[^}]*flex-wrap: wrap/);
    expect(css).toMatch(/\.pd-cm-pending-act \{ flex: none; \}/);
  });
  it(".pool-pick-cap 有定义（flex:none，不挤掉姓名）", () => {
    expect(css).toMatch(/\.pool-pick-cap \{[^}]*flex: none/);
  });
});
