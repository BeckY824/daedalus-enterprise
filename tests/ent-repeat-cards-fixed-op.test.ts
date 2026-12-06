/** 重复咨询待办表：操作列固定右侧、总宽不超 1280 宽外层（约 972px），客户名悬停全称；客户页页头钮有 title。 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const 源 = readFileSync("src/app/(app)/projects/attach/RepeatCards.tsx", "utf8");

describe("RepeatCards 操作列", () => {
  it("两张表的操作列都 fixed right", () => {
    expect((源.match(/key: "op", width: \d+, fixed: "right"/g) ?? []).length).toBe(2);
  });
  it("待办表 scroll.x 与列宽合计一致且 ≤ 972", () => {
    const 块 = 源.slice(源.indexOf("待办列"), 源.indexOf("待审列"));
    const 合计 = [...块.matchAll(/width: (\d+)/g)].reduce((a, m) => a + Number(m[1]), 0);
    const x = Number(/scroll=\{\{ x: (\d+) \}\}[^]*?待审/.exec(源)?.[1] ?? /scroll=\{\{ x: (\d+) \}\}/.exec(源)![1]);
    expect(x).toBe(合计);
    expect(合计).toBeLessThanOrEqual(972);
  });
  it("客户名带 title 悬停全称", () => {
    expect(源).toMatch(/dataIndex: "客户名"[^\n]*title=\{v\}/);
  });
  it("客户页页头重复客户处理钮有 title", () => {
    const v = readFileSync("src/app/(app)/customers/CustomersView.tsx", "utf8");
    expect(v).toMatch(/cust-head-ho" icon=\{<CopyOutlined \/>\} title=/);
  });
});
