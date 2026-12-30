import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// 卡本身换成记 props 的假件：这里只验口——装着原样传到，没装什么都不出、函数不调
const 收到 = vi.hoisted(() => [] as [string, unknown][]);
const 假 = vi.hoisted(() => (名: string) => (p: unknown) => { 收到.push([名, p]); return 名; });
const P = "@/app/(app)/projects/[id]";
vi.mock("@/packs/finance/ui/projects/id/finance/PaymentsCard", () => ({ ProjectPaymentsCard: 假("回款卡") }));
vi.mock("@/packs/finance/ui/projects/id/ProjectAmountCard", () => ({
  default: 假("金额卡"), 摆金额总览卡: () => true, 预计成交行: 假("预计行"), 钱组行: 假("钱组行"), 回款行: 假("回款行"), 已开票行: 假("开票行"),
}));
vi.mock("@/packs/finance/ui/projects/id/OrderFx", () => ({ OrderFxDetail: 假("汇率") }));
vi.mock("@/packs/finance/ui/projects/id/finance/FinanceSlots", () => ({ FinanceSlots: 假("板块"), 进程尾条: 假("尾条") }));
vi.mock("@/packs/finance/ui/projects/id/finance/AcceptDay", () => ({ AcceptDayCell: 假("验收日") }));
vi.mock("@/packs/finance/ui/projects/id/ProjectCommission", () => ({ ProjectCommissionCard: 假("提成卡") }));
vi.mock("@/packs/finance/ui/projects/id/ProjectInvoiceCard", () => ({ ProjectInvoiceCard: 假("发票卡") }));

const { 财务卡口of } = await import("@/packs/project-cards");

const 件们 = ["ProjectPaymentsCard", "ProjectAmountCard", "OrderFx", "FinanceSlots", "进程尾条", "AcceptDayCell", "ProjectCommissionCard", "ProjectInvoiceCard"] as const;
const 行们 = ["预计成交行", "钱组行", "回款行", "已开票行"] as const;
const 画 = (口: ReturnType<typeof 财务卡口of>, 名: (typeof 件们)[number], props: object) =>
  renderToStaticMarkup(createElement(口[名] as ComponentType<object>, props));

describe(`项目页财务卡口（${P}）`, () => {
  it("装着：每张卡原样渲染，props 原样传到", () => {
    const 口 = 财务卡口of(() => true);
    for (const 名 of 件们) {
      收到.length = 0;
      const 值 = { 某项: {} };
      expect(画(口, 名, 值), 名).not.toBe("");
      expect(收到, 名).toHaveLength(1);
      expect((收到[0][1] as { 某项: unknown }).某项, 名).toBe(值.某项);
    }
    收到.length = 0;
    const c = {} as never;
    for (const 名 of 行们) expect(口[名](c), 名).not.toBeNull();
    expect(收到.every(([, p]) => p === c)).toBe(true);
    expect([口.有财务(), 口.摆金额总览卡(c)]).toEqual([true, true]);
  });

  it("没装财务：每张卡渲染为空，几行金额是 null，卡和行都不调", () => {
    const 口 = 财务卡口of(() => false);
    收到.length = 0;
    for (const 名 of 件们) expect(画(口, 名, {}), 名).toBe("");
    const c = {} as never;
    for (const 名 of 行们) expect(口[名](c), 名).toBeNull();
    expect([口.有财务(), 口.摆金额总览卡(c)]).toEqual([false, false]);
    expect(收到).toEqual([]);
  });
});
