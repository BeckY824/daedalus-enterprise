import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const 读 = (f: string) => readFileSync(`src/${f}`, "utf8");

describe("线索瀑布的 0 用浅灰（U311）", () => {
  it("数值为 0 的行带 is-zero，样式用 --text-muted", () => {
    expect(读("packs/board/ui/overview/LeadWaterfall.tsx")).toContain('className={r.数 ? "wf-n" : "wf-n is-zero"}');
    expect(读("app/styles/06-visual-system.css")).toMatch(/\.wf-n\.is-zero \{ color: var\(--text-muted\);/);
  });
});
