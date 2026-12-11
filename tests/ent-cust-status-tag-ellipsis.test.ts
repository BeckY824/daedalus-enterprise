/**
 * 客户列表「客户状态」列：Tag 一行省略号 + 悬停全文，最小宽不低于 96 并跟随状态宽。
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

it("最小宽不低于 96 并跟随状态宽（第 1 列：表头 + 最长状态名放得下；1280 不整页横滚），默认九项里最长的取值放得下", () => {
  const m = /最小宽: Math\.max\((\d+), 状态宽\)/.exec(行);
  expect(m).not.toBeNull();
  const 底 = Number(m![1]);
  expect(底).toBeGreaterThanOrEqual(96);
  expect(行).toMatch(/width: Math\.max\(宽\(110, 96\), 状态宽\)/);
  const 最长 = Math.max(...字典定义.custStatus.默认.map((n: string) => [...n].length));
  expect(最长).toBe(2);
  // 两字：24 + 16 = 40，96 扣格子内边距约 16 剩 80，放得下
  expect(底 - 16).toBeGreaterThanOrEqual(最长 * 12 + 16);
});
