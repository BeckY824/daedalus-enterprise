/** 节假日表缺年告警：当前年或下一年没录表就列出来（设置页提示），不静默回落；时钟由用例注入，不写死日期 */
import { describe, it, expect } from "vitest";
import { 节假日表, 缺节假日表的年 } from "@/lib/enterprise/cn-workday";

const 年们 = Object.keys(节假日表).map(Number).sort((a, b) => a - b);
const 最后年 = 年们[年们.length - 1];
/** 北京某年某月某日中午 */
const 当天 = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 4));

describe("缺节假日表的年", () => {
  it("当前年和下一年都录了：不告警", () => {
    expect(缺节假日表的年(当天(最后年 - 1, 6, 15))).toEqual([]);
  });
  it("当前年录了、下一年没录：只报下一年", () => {
    expect(缺节假日表的年(当天(最后年, 6, 15))).toEqual([最后年 + 1]);
  });
  it("当前年也没录：两年都报", () => {
    expect(缺节假日表的年(当天(最后年 + 1, 6, 15))).toEqual([最后年 + 1, 最后年 + 2]);
  });
  it("按北京日历年算：北京已进新年（UTC 还在旧年 12-31）", () => {
    expect(缺节假日表的年(new Date(Date.UTC(最后年, 11, 31, 17)))).toEqual([最后年 + 1, 最后年 + 2]);
  });
});
