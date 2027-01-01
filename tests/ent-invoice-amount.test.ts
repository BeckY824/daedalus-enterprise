/** 可开票金额纯函数（E-628，lib/project-core/invoice-amount.ts）和历史变更里的手改 / 勾的文字（packs/finance/lib/invoiced.ts 已开票历史文）。数据都是编的 */
import { describe, it, expect } from "vitest";
import { 可开票金额, 可开票币种, 认手改金额 } from "@/lib/project-core/invoice-amount";
import { 已开票历史文, 改可开票金额动作, 已开票动作们 } from "@/packs/finance/lib/invoiced";
import { 钱格改动 } from "@/lib/project-core/inline-edit";

const 底 = { contractAmount: null, brokerFee: null, otherFee: null, invoiceAmountOverride: null };

describe("可开票金额", () => {
  it("合同金额 − 居间费 − 其他费用；空费用按 0", () => {
    expect(可开票金额({ ...底, contractAmount: 1000 })).toEqual({ 值: 1000, 手改: false });
    expect(可开票金额({ ...底, contractAmount: 1000, brokerFee: 100, otherFee: 50 })).toEqual({ 值: 850, 手改: false });
    expect(可开票金额({ ...底, contractAmount: 1000, otherFee: 50 })).toEqual({ 值: 950, 手改: false });
  });
  it("合同金额空 = 算不出（费用填了也一样）；0 算已填", () => {
    expect(可开票金额({ ...底, brokerFee: 10 })).toEqual({ 值: null, 手改: false });
    expect(可开票金额({ ...底, contractAmount: 0 })).toEqual({ 值: 0, 手改: false });
  });
  it("去掉浮点尾巴", () => {
    expect(可开票金额({ ...底, contractAmount: 0.3, brokerFee: 0.1, otherFee: 0.1 }).值).toBe(0.1);
  });
  it("手改值为准，合同金额空也显示手改值；手改 0 也算手改", () => {
    expect(可开票金额({ ...底, contractAmount: 1000, brokerFee: 100, invoiceAmountOverride: 700 })).toEqual({ 值: 700, 手改: true });
    expect(可开票金额({ ...底, invoiceAmountOverride: 0 })).toEqual({ 值: 0, 手改: true });
  });
  it("币种跟合同金额，没有落项目币种", () => {
    expect(可开票币种({ contractCurrency: "USD", currency: "CNY" })).toBe("USD");
    expect(可开票币种({ contractCurrency: null, currency: "CNY" })).toBe("CNY");
  });
  it("手改金额：空 = 恢复公式；负数 / 非数 / 过大拒", () => {
    expect(认手改金额(null)).toEqual({ ok: true, 值: null });
    expect(认手改金额(12.345)).toEqual({ ok: true, 值: 12.35 });
    for (const v of [-1, "9", Number.NaN, Infinity, 1e13]) expect(认手改金额(v).ok).toBe(false);
  });
});

describe("开票记录文字", () => {
  const 叫 = (id: string | null) => (id ? `人${id}` : null);
  it("手改动作归在开票记录里，带改前改后和原因", () => {
    expect(已开票动作们).toContain(改可开票金额动作);
    const r = 已开票历史文({ action: 改可开票金额动作, detail: JSON.stringify({ 改前: 850, 改后: 800, 改后已手改: true, 币种: "CNY", 原因: "客户减了" }) }, 叫);
    expect(r.文).toBe("手改可开票金额");
    expect(r.因.join("；")).toContain("原因：客户减了");
    expect(r.因[0]).toContain("850");
    expect(r.因[0]).toContain("800");
    expect(已开票历史文({ action: 改可开票金额动作, detail: JSON.stringify({ 改前: 800, 改后: 850, 改后已手改: false }) }, 叫).文).toBe("恢复按公式算可开票金额");
  });
  it("勾上带当时的可开票金额；老记录（没记）不报错", () => {
    expect(已开票历史文({ action: "invoice", detail: JSON.stringify({ 可开票金额: 850, 已手改: true, 币种: "CNY" }) }, 叫).因[0]).toContain("已手改");
    expect(已开票历史文({ action: "invoice", detail: JSON.stringify({ 可开票金额: 850, 币种: "CNY", 负责人: "u1" }) }, 叫).因).toEqual(["负责人 人u1", expect.stringContaining("可开票金额")]);
    expect(已开票历史文({ action: "invoice", detail: JSON.stringify({ 负责人: "u1" }) }, 叫)).toEqual({ 文: "标为已开票", 因: ["负责人 人u1"] });
  });
});

describe("就地改的居间费、其他费用", () => {
  it("只存数，不带币种", () => {
    expect(钱格改动("居间费", { 数: 5, 币: "USD" })).toEqual({ brokerFee: 5 });
    expect(钱格改动("其他费用", { 数: null, 币: "USD" })).toEqual({ otherFee: null });
  });
});
