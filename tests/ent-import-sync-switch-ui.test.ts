/**
 * 企业版导入·同步与切换（UI-06b，2-三-3a/b）：只读源码守门。
 *  3a 飞书 / 钉钉「每晚几点」下拉够宽，「23:00（服务器时间）」不被截断
 *  3b 自动同步关着且没切换过时，「切换」不再红描边，仍可点（普通钮），二次确认照旧
 */
import { readFileSync } from "node:fs";
import { 切换按钮样式 } from "../src/lib/ent-import-switch";
import { describe, expect, it } from "vitest";

const src = readFileSync("src/app/(app)/settings/EnterpriseImportTab.tsx", "utf8");

describe("同步与切换", () => {
  it("3a 频率与几点下拉宽度够放下最长项", () => {
    const 点 = src.match(/style=\{\{ width: (\d+) \}\}\s*value=\{设置\.几点\}/);
    const 频 = src.match(/style=\{\{ width: (\d+) \}\}\s*value=\{设置\.频率\}/);
    expect(Number(点?.[1])).toBeGreaterThanOrEqual(190);
    expect(Number(频?.[1])).toBeGreaterThanOrEqual(120);
  });
  it("3b 切换在自动同步开 / 关两种状态下都不禁用，关着时不红", () => {
    expect(切换按钮样式({ 能同步: true, 自动同步开: false, 忙: false })).toEqual({ danger: false, disabled: false });
    expect(切换按钮样式({ 能同步: true, 自动同步开: true, 忙: false })).toEqual({ danger: true, disabled: false });
    expect(切换按钮样式({ 能同步: false, 自动同步开: false, 忙: false })).toEqual({ danger: true, disabled: false });
    expect(切换按钮样式({ 能同步: true, 自动同步开: false, 忙: true }).disabled).toBe(true);
  });
  it("3b 二次确认流程仍在、不再有「没开过」小字", () => {
    expect(src).toContain("确认切换${名}？");
    expect(src).not.toContain("自动同步没开过");
  });
});
