/** 重复咨询待办表：操作列固定右侧、总宽不超 1280 宽外层（约 972px），客户名悬停全称；客户页页头钮收起时只出一层 Tooltip。 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const 源 = readFileSync("src/app/(app)/projects/attach/RepeatCards.tsx", "utf8");

describe("RepeatCards 操作列", () => {
  it("两张表的操作列宽屏 fixed right、窄屏（<768）不 sticky（375 下 340 宽固定列会盖住客户 / 项目列）", () => {
    expect((源.match(/key: "op", (?:hidden: 视图中, )?width: \d+, fixed: 固定右/g) ?? []).length).toBe(2);
    expect(源).toMatch(/const 宽屏 = !!Grid\.useBreakpoint\(\)\.md;/);
    expect(源).toMatch(/const 固定右 = 宽屏 \? \("right" as const\) : undefined;/);
    // 客户列在操作列之前、不固定，窄屏横向滚动里可见
    expect(源).not.toMatch(/dataIndex: "客户名"[^\n]*fixed/);
  });
  it("待办表 scroll.x 与列宽合计一致且 ≤ 972", () => {
    const 块 = 源.slice(源.indexOf("待办列"), 源.indexOf("待审列"));
    const 合计 = [...块.matchAll(/width: (\d+)/g)].reduce((a, m) => a + Number(m[1]), 0);
    const x = Number(/scroll=\{\{ x: (\d+) \}\}[^]*?待审/.exec(源)?.[1] ?? /scroll=\{\{ x: (\d+) \}\}/.exec(源)![1]);
    expect(x).toBe(合计);
    expect(合计).toBeLessThanOrEqual(972);
  });
  it("客户名省略号截断，悬停全称交给全局 TruncTip（不挂原生 title）", () => {
    expect(源).toMatch(/dataIndex: "客户名"[^\n]*\.\.\.省略/);
    expect(源).not.toMatch(/<span title=/);
  });
  it("客户页页头重复客户处理 / 离职交接钮：收起时 Tooltip 给悬停提示，按钮不再自带 title（不叠两层）", () => {
    const v = readFileSync("src/app/(app)/customers/CustomersView.tsx", "utf8");
    const 行 = (k: string) => v.split("\n").find((l) => l.includes(`const ${k} =`))!;
    for (const k of ["重复处理钮", "离职交接钮"]) {
      expect(行(k)).toMatch(/<Tooltip title=\{图标收了 \?/);
      expect(行(k)).not.toMatch(/<Button[^>]*\stitle=/);
    }
  });
});
