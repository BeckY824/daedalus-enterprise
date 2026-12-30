/**
 * T-1034：一个项目有多份合同时，X³ 签约金额、渠道看板、数据页成功交付金额都要算「全部生效合同的合计」。
 * 口径（E-1149 c）：生效的相加、作废不计、币种不同的不相加各进各的；单份合同和没有合同行的项目一分不变。
 * 测试数据都是编的；时刻都从固定基准推，不看今天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

// 数真发出去的 SQL：企业版的查询走只读通道，挂在 prisma.entProjectContract.findMany 上的 spy 数不到
const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 都等齐 } from "./query-log";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { runQuery, type 签约组成 } from "@/lib/report-run";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 读看板底数 } from "@/packs/channels/lib/channel-dash-db";
import { 项目一段 } from "@/packs/board/ui/overview/project-stats";
import { 本位币份 } from "@/lib/project/order-amount";
import { 读渠道统计 } from "@/packs/channels/lib/channel-stats-db";
import { 订单金额合计 } from "@/lib/agent/records-reply";
import { 签约组成回答 } from "@/lib/agent/metric-parts";
import { 签约口径说明 } from "@/lib/report-query";

const 基准 = 1_800_000_000_000;
const 天 = 86400e3;
type 同 = { kind: string; amount: number; currency: string; status?: string };
let 甲 = "", 客 = "", 渠 = "";

async function 建(name: string, 合同们: 同[], 项: { contractAmount?: number | null; settle?: number } = {}) {
  const 进 = new Date(基准 - 3 * 天);
  const p = await prisma.project.create({ data: {
    name, customerId: 客, ownerId: 甲, creatorId: 甲, channelId: 渠, phase: "订单", node: "尾款结算", result: "交付结清", closedAt: new Date(基准 - 天),
    amount: 1, currency: "CNY", contractAmount: 项.contractAmount ?? null, contractCurrency: 项.contractAmount == null ? null : "CNY", createdAt: new Date(基准 - 5 * 天),
    ...(项.settle ? { settleAmount: 项.settle, settleCurrency: "CNY", settleStatus: "已确认" } : {}),
  } });
  await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 甲, kind: "node", fromPhase: "商机", toPhase: "订单", fromNode: "合同签订", toNode: "生产备货", at: 进 } });
  for (const [i, c] of 合同们.entries()) await prisma.entProjectContract.create({ data: { projectId: p.id, ...c, status: c.status ?? "生效", createdAt: new Date(基准 - 3 * 天 + i * 1000) } });
  return p.id;
}
const 主 = (amount: number, currency = "CNY"): 同 => ({ kind: "主合同", amount, currency });
const 补 = (amount: number, currency = "CNY"): 同 => ({ kind: "补充协议", amount, currency });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基准);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  清能力缓存();
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("multi-contract", true);
  甲 = (await prisma.user.create({ data: { email: "mc@x", name: "测试甲", title: "", role: "SALES", password: "x" } })).id;
  渠 = (await prisma.channel.create({ data: { name: "编造渠道", channelOwnerId: 甲 } })).id;
  客 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000009", salesOwnerId: 甲 } })).id;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 清能力缓存(); });

const 段 = () => [new Date(基准 - 10 * 天), new Date(基准)] as const;
async function 三处() {
  const 组成: 签约组成 = { 总笔数: 0, 不计金额笔数: 0, 没登记签订日期: 0, 笔们: [] };
  const X3 = await runQuery({ metric: "contract_amount", groupBy: null } as never, DEFAULT_BUSINESS, undefined, undefined, 组成);
  const 单数 = await runQuery({ metric: "contract_count", groupBy: null } as never, DEFAULT_BUSINESS);
  const 看板 = (await 读看板底数([渠], new Date(基准))).全部[渠];
  const [从, 到] = 段();
  const 数据页 = await 项目一段(从, 到, "day" as never, "CNY");
  return {
    组成, 单数: 单数.reduce((s, r) => s + r.value, 0),
    X3: Object.fromEntries(X3.map((r) => [r.currency, r.value])),
    看板: Object.fromEntries(看板.成交.map((x) => [x.币种, x.合计])), 看板单数: 看板.订单,
    数据页: { 金额: 数据页.合计.交付金额, 按人: 数据页.按人[0]?.交付金额, 个: 数据页.合计.成功交付, 外币: 数据页.外币 },
  };
}

/** 跑一段，数它发了几句查合同表的 SQL（主连接、只读通道都算） */
async function 数合同查询<T>(做: () => Promise<T>): Promise<{ 果: T; 次: number }> {
  记.句 = []; 记.开 = true;
  try {
    await 都等齐(记.们, 记.句);
    记.句.length = 0;
    const 果 = await 做();
    await 都等齐(记.们, 记.句);
    return { 果, 次: 记.句.filter((q) => q.includes("EntProjectContract")).length };
  } finally { 记.开 = false; }
}

describe("T-1034 多份合同的合计", () => {
  it("主合同 + 补充协议 + 作废：三处都是生效的相加，作废不计", async () => {
    await 建("甲单", [主(100), 补(30), 补(-5), { ...补(999), status: "作废" }], { contractAmount: 100 });
    const r = await 三处();
    expect(r.X3).toEqual({ CNY: 125 });
    expect(r.看板).toEqual({ CNY: 125 });
    expect(r.数据页).toEqual({ 金额: 125, 按人: 125, 个: 1, 外币: 0 });
  });
  it("币种不同：各进各的，单数只算一次；明细带另一币种", async () => {
    await 建("乙单", [主(200, "USD"), 补(50), 补(7, "USD")]);
    const r = await 三处();
    expect(r.X3).toEqual({ USD: 207, CNY: 50 });
    expect(r.看板).toEqual({ USD: 207, CNY: 50 });
    expect(r.数据页).toEqual({ 金额: 50, 按人: 50, 个: 1, 外币: 1 });
    expect([r.单数, r.看板单数]).toEqual([1, 1]);
    expect(r.组成.笔们[0]).toMatchObject({ 金额: 207, 币种: "USD", 别币: [{ 币种: "CNY", 数: 50 }] });
  });
  it("只有补充协议：只算那一笔", async () => {
    await 建("丙单", [补(30)], { contractAmount: 100 });
    const r = await 三处();
    expect([r.X3, r.看板, r.数据页.金额]).toEqual([{ CNY: 30 }, { CNY: 30 }, 30]);
  });
  it("单份合同、没有合同行、结算已确认：一分不变", async () => {
    await 建("单份", [主(100.11)], { contractAmount: 100.11 });
    await 建("没合同行", [], { contractAmount: 20.22 });
    await 建("已结算", [主(300, "USD"), 补(11)], { settle: 1000 });
    const r = await 三处();
    expect(r.X3).toEqual({ CNY: 1120.33 });
    expect(r.看板).toEqual({ CNY: 1120.33 });
    expect(r.数据页.金额).toBeCloseTo(1120.33, 2);
    expect(r.数据页.外币).toBe(0);
    expect(r.组成.笔们.some((x) => "别币" in x)).toBe(false);
  });
  it("多合同关着：仍取项目上那一格，不读合同表", async () => {
    await 建("甲单", [主(100), 补(30)], { contractAmount: 100 });
    await 写能力开关("multi-contract", false);
    const { 果: r, 次 } = await 数合同查询(三处);
    expect([r.X3, r.看板, r.数据页.金额]).toEqual([{ CNY: 100 }, { CNY: 100 }, 100]);
    expect(次).toBe(0);
    // 同一个数法开着时数得到，上面的 0 才算数
    await 写能力开关("multi-contract", true);
    expect((await 数合同查询(三处)).次).toBeGreaterThan(0);
  });
  it("不逐行查库：X³ 签约金额只查一次合同表；三处合起来，1 个项目和 13 个项目查的次数一样", async () => {
    const X3 = () => runQuery({ metric: "contract_amount", groupBy: null } as never, DEFAULT_BUSINESS);
    await 建("头单", [主(10), 补(1)]);
    const 少 = await 数合同查询(三处);
    for (let i = 0; i < 12; i++) await 建(`单${i}`, [主(10), 补(1)]);
    const 多 = await 数合同查询(三处);
    expect(多.果.X3).toEqual({ CNY: 143 });
    expect(少.次).toBeGreaterThan(0);
    expect(多.次).toBe(少.次);
    expect((await 数合同查询(X3)).次).toBe(1);
  });
  it("本位币份：没有别币时等于原来的金额", () => {
    const p = { phase: "订单", amount: 1, currency: "CNY", contractAmount: 88, contractCurrency: "CNY" };
    expect(本位币份(p, "CNY")).toEqual({ 数: 88, 有本位: true, 有外币: false });
    expect(本位币份(p, "USD")).toEqual({ 数: 0, 有本位: false, 有外币: true });
  });
  const 形: [string, 同[], number | null, number | undefined, Record<string, number>][] = [
    ["全部作废", [{ ...主(100), status: "作废" }], 100, undefined, {}],
    ["主合同作废、只剩补充协议", [{ ...主(100), status: "作废" }, 补(30)], 100, undefined, { CNY: 30 }],
    ["只有负数补充", [补(-5)], 100, undefined, { CNY: -5 }],
    ["美元主合同加人民币补充", [主(200, "USD"), 补(50)], null, undefined, { USD: 200, CNY: 50 }],
    ["已确认结算", [主(200, "USD"), 补(50)], null, 1000, { CNY: 1000 }],
    ["人民币合成负数、美元为正", [主(100), 补(-120), 补(9, "USD")], 100, undefined, { CNY: -20, USD: 9 }],
  ];
  it.each(形)("%s：X³ 签约金额、渠道看板、渠道列表、X³ 订单合计、数据页五处一致", async (名, 合同们, 格, 结算, 期) => {
    await 建(名, 合同们, { contractAmount: 格, settle: 结算 });
    const r = await 三处();
    const 去零 = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== 0));
    const 列 = (await 读渠道统计([{ id: 渠, endDate: null, createdAt: new Date(基准 - 10 * 天) }] as never))[渠].累计成交;
    const 问 = (await 订单金额合计({}, false, true)).订单金额合计;
    expect({ X3: 去零(r.X3), 看板: 去零(r.看板), 渠道列表: 去零(Object.fromEntries(列.map((x) => [x.币种, x.合计]))), X3订单: 去零(问), 数据页: r.数据页.金额 })
      .toEqual({ X3: 期, 看板: 期, 渠道列表: 期, X3订单: 期, 数据页: 期.CNY ?? 0 });
  });
  it("X³ 明细：主币种都一样、只有补充协议是外币，也提示不同币种不能相加；没有外币的不提示", async () => {
    await 建("甲单", [主(100), 补(30)]);
    const 答 = async () => { const { 组成 } = await 三处(); return 签约组成回答(组成, true, true); };
    expect(await 答()).not.toHaveProperty("币种说明");
    await 建("乙单", [主(80), 补(9, "USD")]);
    const 说 = String((await 答()).币种说明);
    expect(说).toContain("其他币种金额");
    expect(说).toContain("不能相加");
  });
  it("X³ 口径说明写明多份合同取生效合同的合计", () => {
    expect(签约口径说明("结算优先")).toContain("多份合同取生效合同的合计");
  });
});
