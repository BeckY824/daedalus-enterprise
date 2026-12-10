/**
 * 企业版导入·同步与切换（UI-06b，2-三-3a/b）：只读源码守门。
 *  3a 飞书 / 钉钉「每晚几点」下拉够宽，「23:00（服务器时间）」不被截断
 *  3b 自动同步关着且没切换过时，「切换」不再红描边，改禁用态（点不开确认框）
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const src = readFileSync("src/app/(app)/settings/EnterpriseImportTab.tsx", "utf8");

describe("同步与切换", () => {
  it("3a 频率与几点下拉宽度够放下最长项", () => {
    const 点 = src.match(/style=\{\{ width: (\d+) \}\}\s*value=\{设置\.几点\}/);
    const 频 = src.match(/style=\{\{ width: (\d+) \}\}\s*value=\{设置\.频率\}/);
    expect(Number(点?.[1])).toBeGreaterThanOrEqual(190);
    expect(Number(频?.[1])).toBeGreaterThanOrEqual(120);
  });
  it("3b 自动同步关着且没切换过时切换按钮降级为禁用、不红", () => {
    expect(src).toMatch(/const 切换降级 = 能同步 && !设置\.开 && !设置\.切换;/);
    expect(src).toMatch(/danger=\{!切换降级\} disabled=\{!!忙 \|\| 切换降级\}/);
  });
});
