import { describe, it, expect } from "vitest";
import { 渠道汇总 } from "@/lib/attribution";
import { 签约金额 } from "@/lib/money-db";

// 1220 T-0640：chainAmount 与 chainMoney 同走 签约金额（外币带小数以精确值为准，不用 Contract.amount 的整数）
describe("渠道汇总 chainAmount 走 签约金额", () => {
  it("外币带小数合同：chainAmount 等于 签约金额 之和，不是 amount 之和", () => {
    const contracts = [
      { amount: 3201, money: { currency: "USD", amountExact: 3200.55 } },
      { amount: 100, money: null },
    ];
    const r = 渠道汇总(["c1"], [{ channelId: "c1", referrerCustomerId: null, contracts }]);
    const 期望 = contracts.reduce((s, c) => s + 签约金额(c), 0);
    expect(期望).toBeCloseTo(3300.55);
    expect(r.c1.chainAmount).toBeCloseTo(期望);
    expect(r.c1.chainMoney.find((m) => m.币种 === "USD")?.合计).toBeCloseTo(3200.55);
  });
});
