/** K-04：客户详情状态条主句不被旁注挤没；旁注挪到主行下面单独一行；设置页的 .tri-note 换名后不再作用于状态条 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const 读 = (p: string) => readFileSync(p, "utf8");

describe("K-04 状态条主句优先", () => {
  const css = 读("src/app/globals.css");
  const tsx = 读("src/app/(app)/customers/[id]/TriStateBar.tsx");

  it("主句不被压成两三个字：留最小宽度，仍可省略号", () => {
    expect(css).toMatch(/\.tri-tx \{[^}]*min-width: 6em[^}]*white-space: nowrap[^}]*text-overflow: ellipsis/);
  });

  it("旁注在 .tri-row 外、单独一行、不换行省略号、title 全文", () => {
    expect(tsx).toMatch(/<\/div>\s*\n\s*\{条\.旁注 && <div className="tri-aside"[^>]*title=\{条\.旁注\}/);
    const row = tsx.slice(tsx.indexOf('<div className="tri-row">'), tsx.indexOf("</div>", tsx.indexOf('<div className="tri-row">')));
    expect(row).not.toContain("条.旁注");
    expect(css).toMatch(/\.tri-aside \{[^}]*white-space: nowrap[^}]*text-overflow: ellipsis/);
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
