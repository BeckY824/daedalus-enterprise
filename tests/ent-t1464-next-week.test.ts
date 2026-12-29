/** T-1464 原话「下周二」卡上却是明天。时钟固定注入（北京周一），数据编造。 */
import { describe, it, expect } from "vitest";
import dayjs from "dayjs";
import { 核日子, 原话那天 } from "@/lib/agent/plan-week-check";
import { 并同事计划 } from "@/lib/agent/plan-batch-dup";
import { 北京日 } from "./helpers/beijing-date";

const 日 = 86_400_000;
const 周一 = 1_800_000_000_000 + 3 * 日;
const 天 = (n: number) => 北京日(周一 + n * 日);
const 核 = (原话: string, 给: string, 依据?: string, 事 = "致电确认付款方式", 刻 = 周一) =>
  核日子({ kind: "add_plan", subject: 事, plannedAt: 给 }, 原话, dayjs(刻), 依据).卡.plannedAt;
const 话 = "客户说「下周二我给您致电确认付款方式」";

describe("按原话那句核", () => {
  it.each(["下周二", "", undefined])("给明天、依据 %s → 下周二", (据) => expect(核(话, 天(1), 据)).toBe(天(8)));
  it("别处有「先」也改得对", () => expect(核(`${话}，记一下，先别急`, 天(1), "下周二")).toBe(天(8)));
  it.each([["下周二", 8], ["下周一", 7], ["下下周二", 15], ["本周二", 1], ["周二", 1], ["这周五", 4]])("周一说「%s」给对的不改（+%i）；下周说法早七天的改对", (词, n) => {
    const 句 = `${词}给您致电确认付款方式`;
    expect(核(句, 天(n))).toBe(天(n));
    if (词.startsWith("下")) expect(核(句, 天(n - 7), 词)).toBe(天(n));
  });
  it("周日说下周二", () => expect(核(话, 天(1), "", "致电确认付款方式", 周一 + 6 * 日)).toBe(天(8)));
  it("两件事各归各的", () => {
    const 句 = "下周二致电确认付款方式，周五寄样品";
    expect(核(句, 天(1), "", "致电确认付款方式")).toBe(天(8));
    expect(核("周五寄样品，下周二致电确认付款方式", 天(4), "", "寄样品")).toBe(天(4));
  });
  it("一句里两个日子、对应不上哪句 → 空着", () => {
    expect(核("下周二或下周三致电确认付款方式", 天(1))).toBe("");
    expect(核("下周二开会，下周三交货", 天(1), "", "回访")).toBe("");
  });
  it("写了具体日期听原话；英文说法不出错", () => {
    expect(核("下周二前后不说，1月5日致电确认付款方式", 天(1))).toBe(天(1));
    expect(核("next Tuesday call", 天(1))).toBe(天(1));
  });
});

describe("同一件事两张", () => {
  const 卡 = (n: number, subject = "致电确认付款方式") => ({ kind: "add_plan", customerId: "c", customerName: "编造公司", subject, plannedAt: 天(n) });
  it.each([[1, 8], [8, 1]])("先 +%i 后 +%i：只留 +8", (a, b) => {
    const 们 = [卡(a), 卡(b)];
    并同事计划(们, 原话那天(话, new Date(周一)));
    expect(们.map((c) => c.plannedAt)).toEqual([天(8)]);
  });
  it("原话两处日子：两张都留", () => {
    const 们 = [卡(8), 卡(9)];
    并同事计划(们, 原话那天("下周二致电确认付款方式，下周三再致电确认付款方式", new Date(周一)));
    expect(们).toHaveLength(2);
  });
});

describe("月底、年底跨过去", () => {
  it.each([["月底", 7], ["年底", 4]])("%s周一说下周二", (_名, 前几位) => {
    let 刻 = 周一;
    while (北京日(刻).slice(0, 前几位) === 北京日(刻 + 8 * 日).slice(0, 前几位)) 刻 += 7 * 日;
    for (const 给 of [北京日(刻 + 日), 北京日(刻 + 8 * 日)]) expect(核(话, 给, "下周二", "致电确认付款方式", 刻)).toBe(北京日(刻 + 8 * 日));
  });
});
