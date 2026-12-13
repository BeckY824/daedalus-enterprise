/* 复盘「卡点」列表窄容器（手机 390、1024 带 AI 栏）不挤扁（小尾巴 9 / U-10 ①）：静态钉住——
   容器 ≤760 时表格给最小宽（外框横滚）、七列 px 列宽、每格一行；宽度实量（scrollWidth / 一行高）以 PR CI 的界面用例为准（mini 与 CI 字体度量不同）。 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 样 = fs.readFileSync(path.join(process.cwd(), "src/app/styles/15-cust-list-la-lb.css"), "utf8");

describe("复盘卡点列表：窄容器不挤扁", () => {
  const m = /@container \(max-width: 760px\) \{\s*:root:root \.rbk-tbl \{ min-width: (\d+)px; \}([\s\S]*?)\n\}/.exec(样);
  it("容器 ≤760：表格最小宽 + 单元格不换行（外框 .rbk-tbl-wrap 本来就 overflow-x: auto）", () => {
    expect(m, "缺窄容器块").not.toBeNull();
    expect(m![2]).toMatch(/\.rbk-tbl td \{ white-space: nowrap; \}/);
    expect(样).toMatch(/\.rbk-tbl-wrap \{[^}]*overflow-x: auto/);
  });
  it("七列都是 px 列宽，加起来不超过最小宽（不靠百分比被压）", () => {
    const 宽 = [...m![2].matchAll(/th:nth-child\((\d)\) \{ width: (\d+)px; \}/g)];
    expect(宽.map((x) => Number(x[1]))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    const 和 = 宽.reduce((a, x) => a + Number(x[2]), 0);
    expect(和).toBeLessThanOrEqual(Number(m![1]));
    expect(Number(m![1]) - 和).toBeLessThanOrEqual(40);
  });
});
