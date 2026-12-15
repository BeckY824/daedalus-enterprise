/**
 * 金额第二刀 G 单：多合同开着时，看板 / 数据页 / 渠道统计 / 复盘 / AI 的合计用合同合计。
 *   一、对拍：同一批项目，SQL 孪生（按展示金额分组 / 展示外币条件 + 带合同行的外币个数）= 纯函数（合计合同 + 订单展示金额含来源）
 *   二、关着（不传合同开）：和改前一字不差，不多读合同表
 *   三、多币种：每个币种各进各的合计，不只取主币种；个数只算一次
 *   四、复盘回款、渠道累计成交的别币
 * 测试数据都是编的；不依赖今天的日期。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 合计合同, 别币种们, type 合同行 } from "@/lib/project/contracts";
import { 按展示金额分组, 展示外币条件, 带合同行的外币个数, 订单展示金额含来源 } from "@/lib/project/order-amount";
import { 换合同合计 } from "@/lib/project/contracts-db";
import { 算回款 } from "@/lib/project/review-extras";
import { 按币种合计 } from "@/lib/review/metrics";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";

type 种 = { name: string; phase: string; amount: number; currency?: string; contractAmount?: number | null; contractCurrency?: string | null; settle?: { amount: number; currency: string }; 合同们?: { kind: string; amount: number; currency: string; status?: string }[] };
const 种们: 种[] = [
  { name: "商机无合同", phase: "商机", amount: 10, currency: "CNY" },
  { name: "订单只项目一格", phase: "订单", amount: 1, currency: "CNY", contractAmount: 100, contractCurrency: "CNY" },
  { name: "订单两份人民币", phase: "订单", amount: 1, currency: "CNY", contractAmount: 5, contractCurrency: "CNY", 合同们: [{ kind: "主合同", amount: 100, currency: "CNY" }, { kind: "补充协议", amount: -30, currency: "CNY" }] },
  { name: "订单多币种", phase: "订单", amount: 1, currency: "CNY", 合同们: [{ kind: "主合同", amount: 200, currency: "USD" }, { kind: "补充协议", amount: 50, currency: "CNY" }, { kind: "补充协议", amount: 7, currency: "USD" }] },
  { name: "订单作废一份", phase: "订单", amount: 1, currency: "CNY", 合同们: [{ kind: "主合同", amount: 80, currency: "CNY" }, { kind: "补充协议", amount: 40, currency: "CNY", status: "作废" }] },
  { name: "订单全作废", phase: "订单", amount: 9, currency: "CNY", contractAmount: 77, contractCurrency: "CNY", 合同们: [{ kind: "主合同", amount: 60, currency: "CNY", status: "作废" }] },
  { name: "订单结算已确认", phase: "订单", amount: 1, currency: "CNY", settle: { amount: 999, currency: "CNY" }, 合同们: [{ kind: "主合同", amount: 300, currency: "USD" }, { kind: "补充协议", amount: 11, currency: "CNY" }] },
  { name: "商机带合同行", phase: "商机", amount: 20, currency: "CNY", 合同们: [{ kind: "主合同", amount: 500, currency: "CNY" }] },
  { name: "订单外币单一份", phase: "订单", amount: 1, currency: "CNY", 合同们: [{ kind: "主合同", amount: 90, currency: "EUR" }] },
];

let ids: Record<string, string> = {};
beforeEach(async () => {
  await resetDb();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await prisma.user.create({ data: { email: "g1@x", name: "测试甲", title: "", role: "SALES", password: "x" } });
  const cu = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000009", salesOwnerId: u.id } });
  ids = {};
  for (const x of 种们) {
    const p = await prisma.project.create({ data: { name: x.name, customerId: cu.id, ownerId: u.id, creatorId: u.id, phase: x.phase, node: x.phase === "订单" ? "生产备货" : "需求沟通", amount: x.amount, currency: x.currency ?? "CNY", contractAmount: x.contractAmount ?? null, contractCurrency: x.contractCurrency ?? null, ...(x.settle ? { settleAmount: x.settle.amount, settleCurrency: x.settle.currency, settleStatus: "已确认" } : {}) } });
    ids[x.name] = p.id;
    let t = 0;
    for (const c of x.合同们 ?? []) await prisma.entProjectContract.create({ data: { projectId: p.id, kind: c.kind, amount: c.amount, currency: c.currency, status: c.status ?? "生效", createdAt: new Date(1_000_000 + (t++) * 1000) } });
  }
});

/** 纯函数那一边：每个项目取合同合计 → 订单展示金额 → 按 阶段 + 币种 合计（别的币种各进各的、个数只记主币种） */
async function 纯函数按阶段币种(结算开: boolean) {
  const 项目们 = await prisma.project.findMany({ include: { entContracts: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } } });
  const 出 = new Map<string, { n: number; sum: number }>();
  const 记 = (phase: string, cur: string, n: number, sum: number) => { const k = `${phase}|${cur}`; const g = 出.get(k) ?? { n: 0, sum: 0 }; g.n += n; g.sum = Math.round((g.sum + sum) * 100) / 100; 出.set(k, g); };
  for (const p of 项目们) {
    const 合同 = 合计合同(p.entContracts as unknown as 合同行[], p);
    const 行 = 合同.来源 === "合同表" ? { ...p, contractAmount: 合同.数, contractCurrency: 合同.币种 } : p;
    const 钱 = 订单展示金额含来源(行, 结算开);
    记(p.phase, 钱.币种, 1, 钱.数);
    if (钱.来源 === "合同") for (const 别 of 别币种们(合同)) 记(p.phase, 别.币种, 0, 别.数);
  }
  return 出;
}
async function SQL按阶段币种(结算开: boolean, 合同开: boolean) {
  const 组 = await 按展示金额分组(prisma, {}, ["phase", "currency"] as const, 结算开, 合同开);
  const 出 = new Map<string, { n: number; sum: number }>();
  for (const g of 组) 出.set(`${g.phase}|${g.currency}`, { n: g._count._all, sum: Math.round(g._sum.amount * 100) / 100 });
  return 出;
}
const 去零 = (m: Map<string, { n: number; sum: number }>) => new Map([...m].filter(([, v]) => v.n !== 0 || v.sum !== 0));

describe("一、对拍：SQL 孪生 = 纯函数", () => {
  it.each([true, false])("按展示金额分组（结算开 = %s）：每个 阶段 + 币种 的个数、合计一致", async (结算开) => {
    const 纯 = 去零(await 纯函数按阶段币种(结算开));
    const 库 = 去零(await SQL按阶段币种(结算开, true));
    expect(Object.fromEntries(库)).toEqual(Object.fromEntries(纯));
  });
  it("多币种：USD 和 CNY 各进各的合计；个数只算一次（主币种那份）", async () => {
    const 库 = await SQL按阶段币种(false, true);
    // 订单：多币种（USD 207 + CNY 50）、外币单（EUR 90）、结算那单取合同（未开结算）USD 300 + CNY 11
    expect(库.get("订单|USD")?.sum).toBe(207 + 300);
    expect(库.get("订单|EUR")).toEqual({ n: 1, sum: 90 });
    const 全部个数 = [...库.values()].reduce((s, g) => s + g.n, 0);
    expect(全部个数).toBe(种们.length);
  });
  it("结算已确认的订单仍按结算金额，不取合同合计（它的 USD 300 / CNY 11 合同不进合计）", async () => {
    const 库 = await SQL按阶段币种(true, true);
    expect(库.get("订单|USD")?.sum ?? 0).toBe(207);
    // 人民币订单：只项目一格 100（没有合同行）、两份人民币 70、作废后的 80、全作废 0（合同表有行但都不计）、多币种的 CNY 50、外币单 0、结算单 999
    expect(库.get("订单|CNY")!.sum).toBe(100 + 70 + 80 + 0 + 50 + 999);
  });
  it("展示外币条件（合同开）+ 带合同行的外币个数 = 纯函数数的外币单数", async () => {
    for (const 结算开 of [false, true]) {
      const 库 = (await prisma.project.count({ where: 展示外币条件("CNY", 结算开, true) })) + (await 带合同行的外币个数(prisma, {}, "CNY", 结算开));
      const 项目们 = await prisma.project.findMany({ include: { entContracts: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } } });
      let 纯 = 0;
      for (const p of 项目们) {
        const 合同 = 合计合同(p.entContracts as unknown as 合同行[], p);
        const 钱 = 订单展示金额含来源(合同.来源 === "合同表" ? { ...p, contractAmount: 合同.数, contractCurrency: 合同.币种 } : p, 结算开);
        if (钱.来源 === "合同" && 合同.来源 === "合同表" ? 合同.分币种.some((x) => x.币种 !== "CNY" && x.数 > 0) : 钱.数 > 0 && 钱.币种 !== "CNY") 纯++;
      }
      expect(库, `结算开 ${结算开}`).toBe(纯);
    }
  });
});

describe("二、关着：一字不差、不读合同表", () => {
  it("不传合同开：和只看项目上那一格一致；有合同行的项目不被排掉", async () => {
    const 库 = await SQL按阶段币种(false, false);
    const 项目们 = await prisma.project.findMany();
    const 期望 = new Map<string, number>();
    for (const p of 项目们) { const 钱 = 订单展示金额含来源(p, false); 期望.set(`${p.phase}|${钱.币种}`, Math.round(((期望.get(`${p.phase}|${钱.币种}`) ?? 0) + 钱.数) * 100) / 100); }
    expect(Object.fromEntries([...库].map(([k, v]) => [k, v.sum]))).toEqual(Object.fromEntries(期望));
    expect([...库.values()].reduce((s, g) => s + g.n, 0)).toBe(种们.length);
  });
  it("换合同合计：关着原数组原样返回（同一个引用）、不查库；开着换成合计并带别币", async () => {
    const 行们 = await prisma.project.findMany({ select: { id: true, contractAmount: true, contractCurrency: true, currency: true } });
    await 写能力开关("finance-mgmt", false); await 写能力开关("multi-contract", false);
    expect(await 换合同合计(行们)).toBe(行们);
    await 写能力开关("finance-mgmt", true); await 写能力开关("multi-contract", true);
    const 开 = await 换合同合计(行们);
    const 多 = 开.find((r) => r.id === ids["订单多币种"])!;
    expect(多.contractAmount).toBe(207);
    expect(多.contractCurrency).toBe("USD");
    expect(多.别币).toEqual([{ 币种: "CNY", 数: 50 }]);
    expect(开.find((r) => r.id === ids["订单只项目一格"])!.contractAmount).toBe(100);
  });
});

describe("四、别币进复盘回款、渠道累计成交", () => {
  it("算回款：主币种不是本位币、别币是本位币时，待回款算本位币那份；别的外币记外币项目", () => {
    const r = 算回款([{ contractAmount: 200, contractCurrency: "USD", currency: "CNY", result: null, 别币: [{ 币种: "CNY", 数: 50 }], entPayments: [{ currency: "CNY", amount: 20 }] }], "CNY");
    expect(r).toEqual({ 已回款: 20, 待回款: 30, 外币项目: 1 });
    // 没有别币：和改前一样（USD 合同不进待回款）
    expect(算回款([{ contractAmount: 200, contractCurrency: "USD", currency: "CNY", result: null, entPayments: [] }], "CNY")).toEqual({ 已回款: 0, 待回款: 0, 外币项目: 1 });
  });
  it("按币种合计：别币各进各的币种；没有别币一字不差", () => {
    expect(按币种合计([{ amount: 207, currency: "USD", 别币: [{ 币种: "CNY", 数: 50 }] }, { amount: 100, currency: "CNY" }])).toEqual([{ 币种: "USD", 合计: 207 }, { 币种: "CNY", 合计: 150 }].sort((a, b) => b.合计 - a.合计));
    expect(按币种合计([{ amount: 3, currency: "CNY" }, { amount: 0, currency: "USD" }])).toEqual([{ 币种: "CNY", 合计: 3 }]);
  });
});
