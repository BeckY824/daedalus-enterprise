import { describe, expect, it } from "vitest";
import { 待确认字, 待财务确认 } from "@/packs/finance/lib/payment-pct";

const 笔 = (amount: number, 财务看过?: boolean, currency = "CNY") => ({ amount, currency, ...(财务看过 === undefined ? {} : { 财务看过 }) });

describe("当前回款里待财务确认的部分（T-1425）", () => {
  it("只加待确认的那几笔", () => {
    expect(待确认字([笔(400, true), 笔(200, false)])).toBe("¥ 200");
  });
  it("全确认了、没有回款：不出这句", () => {
    expect(待确认字([笔(400, true), 笔(200, true)])).toBeNull();
    expect(待确认字([])).toBeNull();
  });
  it("财务确认没开 / 老单没有确认状态：不算待确认", () => {
    expect(待财务确认(笔(100))).toBe(false);
    expect(待确认字([笔(100), 笔(400, true)])).toBeNull();
  });
  it("两种币各写各的，不相加", () => {
    const 字 = 待确认字([笔(200, false), 笔(30, false, "USD"), 笔(100, false), 笔(9, true, "USD")])!;
    expect(字.split(" · ")).toHaveLength(2);
    expect(字).toContain("300");
    expect(字).toContain("30");
    expect(字).not.toContain("39");
  });
});
