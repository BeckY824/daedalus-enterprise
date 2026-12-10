import { 读全局样式 } from "./css-read";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 防回退：成员表「有效/无效」列（58 宽 + clamp-1 会把「12/3」截掉）和起算日期行（整句 nowrap 在 390 宽截掉句尾状态）
const css = 读全局样式();
const tsx = readFileSync("src/app/(app)/settings/MembersTab.tsx", "utf8");
const hist = readFileSync("src/app/(app)/settings/HistoryFromRow.tsx", "utf8");

describe("成员表有效/无效列", () => {
  it("列宽 80（手机 90），格内不再 clamp-1，改 nowrap", () => {
    expect(tsx).toMatch(/width: 手机 \? \(有无效列 \? 90 : 80\) : 有无效列 \? 80 : 52/);
    expect(tsx).not.toMatch(/clamp-1[^\n]*member-follow-split/);
    expect(css).toMatch(/\.member-table \.member-follow-split \{[^}]*white-space: nowrap/);
    expect(css).toMatch(/\.member-table \.ant-table-thead th \{ white-space: nowrap/);
  });
});

describe("历史起算日期行", () => {
  it("只放「日期 起算 · 已到/未到」，允许折行，不重复起算说明", () => {
    expect(css).toMatch(/\.org-hist-from-line \{[^}]*white-space: normal/);
    expect(hist).toMatch(/起算 · \$\{值\.已到 \? "已到" : "未到"\}/);
    expect(hist).not.toMatch(/data-testid="org-history-from-value">\s*\{[^}]*起算说/);
  });
});
