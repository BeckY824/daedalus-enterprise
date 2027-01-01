/**
 * 结算卡的底价字段名（金额第一刀·界面，1212A-67D）：读结算底价 回 { 底价, 币种, 已固定 }，界面格要 { 值, 币种, 已固定 }。
 * 钉住：库里有底价时，结算格of 给界面的 底价.值 真的是那个数（字段名对不上界面会拿到 undefined、底价不显示）。
 * 不连库（假 db）、不依赖日期。
 */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/project-core/settle-switch", () => ({ 结算开着: () => true }));
vi.mock("@/lib/enterprise/permissions", () => ({ 能填结算: () => true, 能撤销结算确认: () => true }));
vi.mock("@/lib/team-scope", () => ({ 看全部: (f: () => unknown) => f(), 结算写: (f: () => unknown) => f() }));

vi.mock("@/lib/prisma", () => ({ prisma: {}, default: {} }));
vi.mock("@/lib/check-then-write", () => ({ 查完再写: (f: unknown) => f }));

import { 结算格of } from "@/packs/finance/lib/settle-card";

const 行 = { id: "p1", phase: "订单", currency: "CNY", contractCurrency: "CNY", settleAmount: 100, settleCurrency: "CNY", settleStatus: "待确认", settleConfirmedById: null, settleConfirmedAt: null, invoicedAmount: null };
const 假库 = (c: object | null) => ({ entCommission: { findUnique: async () => c } }) as never;

describe("结算格of 的底价字段名", () => {
  it("库里有底价：底价.值 = 底价、币种、已固定都带到", async () => {
    const 格 = await 结算格of({} as never, null, 行, () => null, false, 假库({ basePrice: 800000, basePriceCurrency: "USD", fixedAt: null }));
    expect(格?.底价).toEqual({ 值: 800000, 币种: "USD", 已固定: false, 财务能写: false });
  });
  it("没填底价：值 = null；已固定照实", async () => {
    expect((await 结算格of({} as never, null, 行, () => null, false, 假库(null)))?.底价).toEqual({ 值: null, 币种: null, 已固定: false, 财务能写: true });
    // 底价原币种为空 = 项目币种（行里项目币种 CNY）
    expect((await 结算格of({} as never, null, 行, () => null, false, 假库({ basePrice: 5, basePriceCurrency: null, fixedAt: new Date(0) })))?.底价).toEqual({ 值: 5, 币种: "CNY", 已固定: true, 财务能写: false });
    expect((await 结算格of({} as never, null, { ...行, currency: "USD" }, () => null, false, 假库({ basePrice: 5, basePriceCurrency: null, fixedAt: null })))?.底价?.币种).toBe("USD");
  });
});

describe("结算格of 隐藏结算底价（T-0497，T-0696 改成按看的人藏）", () => {
  it("底价隐（隐藏结算底价开着、看的人是销售且不是按底价提成的负责人本人）：库里有底价也给 null、不读库；不隐 / 不传照给（对照）", async () => {
    let 读过 = 0;
    const 库 = { entCommission: { findUnique: async () => { 读过++; return { basePrice: 800000, basePriceCurrency: "USD", fixedAt: null }; } } } as never;
    const 格 = await 结算格of({} as never, null, 行, () => null, true, 库, undefined, undefined, true);
    expect(格?.底价, "底价隐：不给底价").toBeNull();
    expect(读过, "也不去读库里的底价").toBe(0);
    expect((await 结算格of({} as never, null, 行, () => null, true, 库, undefined, undefined, false))?.底价).toEqual({ 值: 800000, 币种: "USD", 已固定: false, 财务能写: false });
    expect((await 结算格of({} as never, null, 行, () => null, true, 库))?.底价).toEqual({ 值: 800000, 币种: "USD", 已固定: false, 财务能写: false });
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

describe("结算格of 开票% 的分母是可开票金额（E-1135 / E-1147）", () => {
  const 取 = async (补: object) => 结算格of({} as never, null, { ...行, settleAmount: 200, invoicedAmount: 100, ...补 }, () => null, false, 假库(null));
  it("不看结算状态和结算金额：待确认 / 没填 / 已确认、结算金额空，只要合同金额在就有数；格里带着可开票金额", async () => {
    for (const settleStatus of ["待确认", null, "已确认"]) {
      const 格 = await 取({ settleStatus, contractAmount: 400, brokerFee: 100, otherFee: 100 });
      expect(格?.可开票金额).toBe(200);
      expect(格?.开票比).toBe(50);
    }
    expect((await 取({ settleStatus: "已确认", settleAmount: null, contractAmount: 400 }))?.开票比).toBe(25);
    expect((await 取({ settleStatus: "已确认", settleAmount: 999999, contractAmount: 400 }))?.开票比).toBe(25);
  });
  it("手改以手改值为准；合同金额没填 / 可开票为 0 / 已开票空 = null（界面「—」）；超过 100% 照实", async () => {
    expect((await 取({ contractAmount: 1000, invoiceAmountOverride: 400 }))?.开票比).toBe(25);
    expect((await 取({ contractAmount: null }))?.开票比).toBeNull();
    expect((await 取({ contractAmount: null }))?.可开票金额).toBeNull();
    expect((await 取({ contractAmount: 100, brokerFee: 100 }))?.开票比).toBeNull();
    expect((await 取({ contractAmount: 400, invoicedAmount: null }))?.开票比).toBeNull();
    expect((await 取({ contractAmount: 50 }))?.开票比).toBe(200);
  });
});

describe("结算格of 币种：人民币合同只录了美元发票（1215A-27 ⑥）", () => {
  const 取 = async (补: object) => 结算格of({} as never, null, { ...行, contractCurrency: "CNY", currency: "CNY", invoicedAmount: 100, contractAmount: 1000, ...补 }, () => null, false, 假库(null));
  it("已开币种 = USD、合同币种 CNY：已开票币种取 USD，可开票币种取 CNY，开票比不算（币种不同）", async () => {
    const 格 = await 取({ 已开币种: "USD" });
    expect(格).toMatchObject({ 已开票币种: "USD", 可开票币种: "CNY", 开票比: null, 已开票金额: 100, 可开票金额: 1000 });
  });
  it("已开币种和合同币种一样、或没带：照旧算比例", async () => {
    expect((await 取({ 已开币种: "CNY" }))?.开票比).toBe(10);
    expect((await 取({}))).toMatchObject({ 已开票币种: "CNY", 可开票币种: "CNY", 开票比: 10 });
    expect((await 取({ 已开币种: null }))?.开票比).toBe(10);
  });
});
