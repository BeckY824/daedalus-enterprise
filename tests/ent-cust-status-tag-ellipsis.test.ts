/**
 * 客户列表「客户状态」列：Tag 一行省略号 + 悬停全文，最小宽放得下默认九项里最长的（2 字）。
 * 全站规矩：一行 + 省略号 + 悬停（11-04）。
 */
import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { 字典定义 } from "@/lib/enterprise/dict-kinds";

const 源 = readFileSync("src/app/(app)/customers/CustomersView.tsx", "utf8");
const 行 = 源.split("\n").find((l) => l.includes('key: "custStatus"') && l.includes('title: "客户状态"')) ?? "";

it("客户状态 Tag 带 title 全文、一行省略号、不撑出格子", () => {
  expect(行).toContain("title={v}");
  expect(行).toContain('textOverflow: "ellipsis"');
  expect(行).toContain('whiteSpace: "nowrap"');
  expect(行).toContain('overflow: "hidden"');
  expect(行).toContain('maxWidth: "100%"');
});

it("最小宽不超过 96，且放得下默认九项里最长的取值（字数 × 12px 字号 + Tag 内边距 16 + 单元格内边距 56）", () => {
  const m = /最小宽: (\d+)/.exec(行);
  expect(m).not.toBeNull();
  const 最小宽 = Number(m![1]);
  expect(最小宽).toBeLessThanOrEqual(96);
  const 最长 = Math.max(...字典定义.custStatus.默认.map((n: string) => [...n].length));
  expect(最长).toBe(2);
  // 两字：24 + 16 = 40，加单元格内边距 56 = 96
  expect(最小宽).toBeGreaterThanOrEqual(最长 * 12 + 16 + 56);
});
