/** T-1464 第 1 轮审：本来对的日子不改错、两件事不并成一件。时钟固定注入（北京周一），数据编造。 */
import { describe, it, expect } from "vitest";
import dayjs from "dayjs";
import { 核日子, 原话那天 } from "@/lib/agent/plan-week-check";
import { 并同事计划, 卡序 } from "@/lib/agent/plan-batch-dup";
import { 北京日 } from "./helpers/beijing-date";

const 日 = 86_400_000;
const 周一 = 1_800_000_000_000 + 3 * 日;
const 天 = (n: number) => 北京日(周一 + n * 日);
const 致电 = "致电确认付款方式";

describe("给的日子本来就对，不动", () => {
  it.each<[string, string | undefined, string]>([
    ["明天先把合同发过去，下周二致电客户确认合同", "明天", "发合同给客户确认"],
    ["明天寄样品，下周二致电确认付款方式", "明天", "跟进付款方式和样品"],
    ["下周二致电确认付款方式，不对，是明天", "明天", 致电],
    ["下周二致电确认付款方式，说错了，是这周二", "这周二", 致电],
    ["上周五王总来电，说下周二致电确认付款方式", undefined, 致电],
    ["王总上周五跟我说，下周二致电确认付款方式", "下周二", 致电],
    ["王总上周五跟我说，下周二致电确认付款方式，也就是明天", "下周二", 致电],
    ["昨天说，下周二致电确认付款方式", "下周二", 致电],
    ["先生产样品，下周二寄出", undefined, "安排生产样品"],
    ["先生产样品再下周二寄出", undefined, "安排生产样品"],
  ])("%s 依据 %s", (原话, 据, subject) =>
    expect(核日子({ kind: "add_plan", subject, plannedAt: 天(1) }, 原话, dayjs(周一), 据).卡.plannedAt).toBe(天(1)));

  it.each(["昨天聊得不错", "上周五见过面", "前天寄了样品"])("前面只是提了一句过去的事（%s）：照常算下周", (头) => {
    // 周一说、给明天
    expect(核日子({ kind: "add_plan", subject: 致电, plannedAt: 天(1) }, `${头}，下周二致电确认付款方式`, dayjs(周一), "下周二").卡.plannedAt).toBe(天(8));
    // 周三说、给已经过去的本周一
    expect(核日子({ kind: "add_plan", subject: 致电, plannedAt: 天(0) }, `${头}，下周一致电确认付款方式`, dayjs(周一 + 2 * 日), "下周一").卡.plannedAt).toBe(天(7));
  });

  it("周一到周日说下周几、给早七天的照旧改对", () => {
    for (let d = 0; d < 7; d++) [..."一二三四五六日"].forEach((w, i) => {
      if (i < d) return;
      const r = 核日子({ kind: "add_plan", subject: 致电, plannedAt: 天(i) }, `下周${w}我给您${致电}`, dayjs(周一 + d * 日), "");
      expect(r.卡.plannedAt, `第${d}天说下周${w}`).toBe(天(7 + i));
    });
  });
});

type 卡 = { id: string; kind: string; customerId: string; customerName: string; subject: string; plannedAt: string; projectId?: string; 改下一步?: object };
const 卡 = (n: number, subject: string, id = `add_plan-${n}-c`): 卡 => ({ id, kind: "add_plan", customerId: "c", customerName: "编造公司", subject, plannedAt: 天(n) });
const 并 = (原话: string, 卡们: 卡[], 说过?: Map<string, object>) => {
  const 们: 卡[] = [];
  for (const c of 卡们) { 们.push(c); 并同事计划(们, 原话那天(原话, new Date(周一)), 说过); }
  return 们;
};

describe("两件事两张都留", () => {
  it.each<[string, [number, string][]]>([
    ["下周二上午致电确认付款方式，下午致电确认交期", [[8, 致电], [8, "致电确认交期"]]],
    ["下周二给王工打电话，再给李工打电话", [[8, "给王工打电话"], [8, "给李工打电话"]]],
    ["下周二致电确认付款方式，月底前致电确认交期", [[8, 致电], [20, "致电确认交期"]]],
    ["月底前致电确认交期，下周二致电确认付款方式", [[20, "致电确认交期"], [8, 致电]]],
    ["下周二寄样品，过半个月回访样品", [[8, "寄样品"], [23, "回访样品"]]],
    ["下周二致电确认付款方式，再致电确认交期", [[1, "致电确认交期"], [8, 致电]]],
    ["下周二致电确认付款方式", [[8, 致电], [20, 致电]]],
  ])("%s", (原话, 们) => expect(并(原话, 们.map(([n, s], i) => 卡(n, s, `p${i}`)))).toHaveLength(2));
});

describe("并掉的那张", () => {
  const 原话 = `下周二我给您${致电}`;
  it("项目、改期标记移到留下的那张，卡号不重", () => {
    const 标 = { 项目: "项", 事: "送样", 时: "" };
    const 旧 = { ...卡(1, 致电, "add_plan-0-c"), projectId: "项", 改下一步: 标 };
    const 说过 = new Map<string, object>([[旧.id, 标]]);
    const 们 = 并(原话, [旧, 卡(8, "电话确认付款方式", "add_plan-1-c")], 说过);
    expect(们).toEqual([expect.objectContaining({ id: "add_plan-1-c", plannedAt: 天(8), projectId: "项", 改下一步: 标 })]);
    expect(说过.get("add_plan-1-c")).toBe(标);
    expect(卡序(们)).toBe(2);
  });
  it("留下的那张自己有的不覆盖；拿掉刚放的那张也不重号", () => {
    const 们 = 并(原话, [{ ...卡(8, 致电), projectId: "甲" }, { ...卡(1, 致电), projectId: "乙" }]);
    expect(们).toEqual([expect.objectContaining({ plannedAt: 天(8), projectId: "甲" })]);
    expect(卡序(们)).toBe(2);
  });
});
