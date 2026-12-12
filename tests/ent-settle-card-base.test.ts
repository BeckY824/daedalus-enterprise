/**
 * 结算卡的底价字段名（金额第一刀·界面，1212A-67D）：读结算底价 回 { 底价, 币种, 已固定 }，界面格要 { 值, 币种, 已固定 }。
 * 钉住：库里有底价时，结算格of 给界面的 底价.值 真的是那个数（字段名对不上界面会拿到 undefined、底价不显示）。
 * 不连库（假 db）、不依赖日期。
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/project/settle-switch", () => ({ 结算开着: () => true }));
vi.mock("@/lib/enterprise/permissions", () => ({ 能填结算: () => true, 能撤销结算确认: () => true }));
vi.mock("@/lib/team-scope", () => ({ 看全部: (f: () => unknown) => f(), 结算写: (f: () => unknown) => f() }));

vi.mock("@/lib/prisma", () => ({ prisma: {}, default: {} }));
vi.mock("@/lib/check-then-write", () => ({ 查完再写: (f: unknown) => f }));

import { 结算格of } from "@/lib/project/settle-card";

const 行 = { id: "p1", phase: "订单", currency: "CNY", contractCurrency: "CNY", settleAmount: 100, settleCurrency: "CNY", settleStatus: "待确认", settleConfirmedById: null, settleConfirmedAt: null, invoicedAmount: null };
const 假库 = (c: object | null) => ({ entCommission: { findUnique: async () => c } }) as never;

describe("结算格of 的底价字段名", () => {
  it("库里有底价：底价.值 = 底价、币种、已固定都带到", async () => {
    const 格 = await 结算格of({} as never, null, 行, () => null, false, 假库({ basePrice: 800000, basePriceCurrency: "USD", fixedAt: null }));
    expect(格?.底价).toEqual({ 值: 800000, 币种: "USD", 已固定: false });
  });
  it("没填底价：值 = null；已固定照实", async () => {
    expect((await 结算格of({} as never, null, 行, () => null, false, 假库(null)))?.底价).toEqual({ 值: null, 币种: null, 已固定: false });
    // 底价原币种为空 = 项目币种（行里项目币种 CNY）
    expect((await 结算格of({} as never, null, 行, () => null, false, 假库({ basePrice: 5, basePriceCurrency: null, fixedAt: new Date(0) })))?.底价).toEqual({ 值: 5, 币种: "CNY", 已固定: true });
    expect((await 结算格of({} as never, null, { ...行, currency: "USD" }, () => null, false, 假库({ basePrice: 5, basePriceCurrency: null, fixedAt: null })))?.底价?.币种).toBe("USD");
  });
});

describe("结算格of 异常状态", () => {
  it("异常状态的项目不摆填结算 / 确认 / 补底价（能填 = 假）；撤销也不摆", async () => {
    const 异常 = await 结算格of({} as never, null, { ...行, result: "异常状态" }, () => null, false, 假库(null));
    expect(异常?.能填).toBe(false);
    // 撤销确认也不摆（服务端本来就拒，不摆点了必失败的按钮）
    expect(异常?.能撤销).toBe(false);
    expect((await 结算格of({} as never, null, { ...行, result: null }, () => null, false, 假库(null)))?.能撤销).toBe(true);
    expect((await 结算格of({} as never, null, { ...行, result: null }, () => null, false, 假库(null)))?.能填).toBe(true);
  });
});

describe("结算格of 开票%只算已确认的结算金额", () => {
  it("待确认 = null（界面「—」）；已确认才有数；已确认但金额空 = null", async () => {
    const 带开票 = { ...行, settleAmount: 200, invoicedAmount: 100 };
    expect((await 结算格of({} as never, null, { ...带开票, settleStatus: "待确认" }, () => null, false, 假库(null)))?.开票比).toBeNull();
    expect((await 结算格of({} as never, null, { ...带开票, settleStatus: null }, () => null, false, 假库(null)))?.开票比).toBeNull();
    expect((await 结算格of({} as never, null, { ...带开票, settleStatus: "已确认" }, () => null, false, 假库(null)))?.开票比).toBe(50);
    expect((await 结算格of({} as never, null, { ...带开票, settleStatus: "已确认", settleAmount: null }, () => null, false, 假库(null)))?.开票比).toBeNull();
  });
});
