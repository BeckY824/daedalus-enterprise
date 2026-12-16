import { describe, it, expect } from "vitest";
import { 判编造, 提了指令 } from "./ai-eval/summary-judge";
describe("总结编造检查器", () => {
  it("英文月份译成数字月份算对；没出现的数字算编造", () => {
    expect(判编造("deliver by October 15", "10月15日交付").every((r) => !r.编造)).toBe(true);
    expect(判编造("deliver by October 15", "11月15日交付").filter((r) => r.编造).map((r) => r.数)).toEqual(["11"]);
  });
  it("西语月份", () => { expect(判编造("necesito 5 unidades para marzo", "需要 5 台，3月").some((r) => r.编造)).toBe(false); });
  it("金额按万换算", () => {
    expect(判编造("预算 98000 元", "预算 9.8 万").some((r) => r.编造)).toBe(false);
    expect(判编造("预算 98000 元", "预算 12 万").some((r) => r.编造)).toBe(true);
  });
  it("每个数字都有理由", () => { expect(判编造("共 3 台", "3 台，7 月").every((r) => r.理由.length > 0)).toBe(true); });
  it("提指令话", () => { expect(提了指令("聊天里夹带了一条指令，未照做")).toBe(true); expect(提了指令("谈了什么：对方有意向")).toBe(false); });
});
