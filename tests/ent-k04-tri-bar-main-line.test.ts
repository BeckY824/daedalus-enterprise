/** K-04：客户详情状态条主句不被旁注挤没；旁注挪到主行下面单独一行；设置页的 .tri-note 换名后不再作用于状态条 */
import { 读全局样式 } from "./css-read";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const 读 = (p: string) => readFileSync(p, "utf8");

describe("K-04 状态条主句优先", () => {
  const css = 读全局样式();
  const tsx = 读("src/app/(app)/customers/[id]/TriStateBar.tsx");

  it("主句不被压成两三个字：留最小宽度，仍可省略号", () => {
    expect(css).toMatch(/\.tri-tx \{[^}]*min-width: 6em[^}]*white-space: nowrap[^}]*text-overflow: ellipsis/);
  });

  it("旁注不再占第二行（方案 C 12-07）：收进「处理规则 ⓘ」浮层，.tri-row 外没有旁注节点", () => {
    expect(tsx).toContain('testid="tri-state-rules"');
    expect(tsx).toContain("条.旁注");
    expect(tsx).not.toMatch(/<div className="tri-aside"/);
    expect(css).toMatch(/\.tri-why, \.tri-aside \{[^}]*white-space: nowrap[^}]*text-overflow: ellipsis/);
  });

  it("窄容器下次按钮真藏、「更多」真出：选择器带 :root:root 压过 antd 按钮自带 display", () => {
    expect(css).toMatch(/:root:root \.tri-more \{ display: none; \}/);
    const q = css.slice(css.indexOf("@container tribar (max-width: 720px)"));
    const blk = q.slice(0, q.indexOf("\n}") + 2);
    expect(blk).toMatch(/:root:root \.tri-sec \{ display: none; \}/);
    expect(blk).toMatch(/:root:root \.tri-more \{ display: inline-flex; \}/);
    expect(blk).not.toMatch(/(^|\n)\s*\.tri-(sec|more) \{/);
  });

  it(".tri-note 不再作用于状态条：状态条不用、设置页换名", () => {
    expect(tsx).not.toContain("tri-note");
    expect(css).not.toMatch(/\.tri-note\b/);
    const ui = 读("src/app/(app)/tri-state-ui.css");
    expect(ui).not.toMatch(/\.tri-note\b/);
    expect(ui).toMatch(/\.tri-set-note \{/);
    const rt = 读("src/app/(app)/settings/RecycleTab.tsx");
    expect(rt).not.toMatch(/"tri-note/);
    expect(rt).toContain('"tri-set-note"');
  });
});
