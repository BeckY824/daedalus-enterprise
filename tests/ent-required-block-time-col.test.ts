import { 读全局样式 } from "./css-read";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/** 必填拦截记录的「时间」列：.audit-at 单行 nowrap 约 150px，列宽不能比 AuditTab 窄（152），否则压到操作人列 */
describe("RequiredBlockTab 时间列", () => {
  const src = readFileSync("src/app/(app)/settings/RequiredBlockTab.tsx", "utf8");
  const 时间列 = src.slice(src.indexOf('title: "时间"'), src.indexOf('title: "操作人"'));
  it("列宽 ≥152", () => {
    const w = Number(/width:\s*(\d+)/.exec(时间列)?.[1]);
    expect(w).toBeGreaterThanOrEqual(152);
  });
  it("渲染成单个 audit-at，到分钟显示、到秒放 title", () => {
    expect(时间列).toMatch(/className="audit-at"\s+title=\{dayjs\(v\)\.format\("YYYY-MM-DD HH:mm:ss"\)\}/);
    expect(时间列).toContain('format("YYYY-MM-DD HH:mm")');
  });
});

describe("项目头部长名字", () => {
  it(".page-head h1 单行省略号（项目头部沿用，标记和星 flex:none 不被挤）", () => {
    const css = 读全局样式();
    const 块 = /\.page-head h1 \{[^}]*\}/.exec(css)?.[0] ?? "";
    expect(块).toMatch(/text-overflow:\s*ellipsis/);
    expect(块).toMatch(/white-space:\s*nowrap/);
    expect(css).toMatch(/\.proj-head \.page-head-t h1 \{ min-width: 0; \}/);
  });
});
