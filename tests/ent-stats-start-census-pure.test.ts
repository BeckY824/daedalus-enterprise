/** 起算说明话（首页 AI 问数说清从哪天起算）：不设 = 空串；设了 = 带日期；坏日期当没设。日期都是用例里相对算出来的，不写死 */
import { describe, expect, it } from "vitest";
import { 北京日 } from "./helpers/beijing-date";
import { 起算说明话, 起算条件 } from "@/lib/enterprise/stats-start-pure";

const 年 = 2099;
const 日 = (偏移天: number) => 北京日(new Date(Date.UTC(年, 5, 15, 4) + 偏移天 * 86_400_000));

describe("起算说明话", () => {
  it("没设 = 空串（答话逐字不变）", () => {
    expect(起算说明话(null)).toBe("");
    expect(起算说明话("不是日期")).toBe("");
  });
  it.each([-30, 0, 30])("设了（今天 %i 天）= 说清从哪天起算", (偏移) => {
    expect(起算说明话(日(偏移))).toContain(`${日(偏移)} 起算`);
  });
  it("起算条件：没设 undefined；设了 = 建档日 >= 那天北京 0 点", () => {
    expect(起算条件(null)).toBeUndefined();
    expect(起算条件(日(0))).toEqual({ createdAt: { gte: new Date(`${日(0)}T00:00:00+08:00`) } });
  });
});
