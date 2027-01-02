/**
 * 金额第一刀·读数接线补充（1212A-67B 审后修）：
 *  1. 首页 AI 通用查询（query_records 项目表）：开着时每行带 订单金额 / 订单币种 / 金额来源，和合计同一取法；只读创建人的行不给；关着一字不变
 *  2. 渠道统计「累计成交」：开着按统一取法（结算 → 合同 → 预计），关着不变
 *  3. 提成卡成交金额（读项目提成）：开着取展示金额并给来源，关着不变
 *  4. 查询次数：开着读项目列表最多比关着多 1 句
 * 造数全是编造的；不依赖今天（时间用固定时刻 / 相对 0 时刻）。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

process.env.CRM_CROSS_REQ_CACHE = "0";
const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() { 记.们.delete(this as never); return super.$disconnect(); }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/app/(app)/projects/ProjectsView", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 都等齐, 是连接探测 } from "./query-log";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读组织 } from "@/lib/biz-core/org";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 读渠道统计 } from "@/packs/channels/lib/channel-stats-db";
import { 读项目提成 } from "@/packs/finance/lib/commission-db";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 历史成交无合同来源 } from "@/lib/project-core/system-created";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 人们: Record<string, 人> = {};
let 渠道id = "";
const 项目ids: Record<string, string> = {};
const 作为 = <T,>(谁: 人, fn: () => Promise<T>) => { 忘掉企业版范围(); return 以谁的身份(谁.id, fn); };
const 切开 = async (开: boolean) => { await 写能力开关("finance-mgmt", 开); invalidateSettingsCache(); };
const 跑 = (工具: string, args: Record<string, unknown>, me: 人) =>
  以谁的身份(me.id, () =>
    TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never),
  );

// 订单三种：已确认结算（美元，跨币种）/ 只有合同 / 只有预计；另有一个创建人只读（市场建、销售负责）的已确认结算单。尾号各不相同，漏出来一眼认得
const 造 = [
  { 键: "结算", 名: "补充|结算", 钱: 3331, 合同: 4442, 合同币: "CNY", 结算: { s: "已确认", a: 7773, c: "USD" }, 创建人: "销售" },
  { 键: "合同", 名: "补充|合同", 钱: 3332, 合同: 4443, 合同币: "CNY", 结算: null, 创建人: "销售" },
  { 键: "预计", 名: "补充|预计", 钱: 3333, 合同: null, 合同币: null, 结算: null, 创建人: "销售" },
  { 键: "只读", 名: "补充|只读", 钱: 3334, 合同: 4444, 合同币: "CNY", 结算: { s: "已确认", a: 7774, c: "USD" }, 创建人: "市场" },
] as const;
const 全部钱 = new Set<number>(造.flatMap((p) => [p.钱, ...(p.合同 != null ? [p.合同] : []), ...(p.结算 ? [p.结算.a] : [])]));

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 建人 = async (名: string, role: string, bizRole: string, managerId?: string) => {
    const u = await prisma.user.create({ data: { email: `${名}@t`, name: 名, title: "", role, password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
    人们[名] = { id: u.id, name: 名, email: `${名}@t`, role, title: "", avatar: null };
  };
  await 建人("管理员", "ADMIN", "admin");
  await 建人("经理", "SALES", "sales_mgr");
  await 建人("销售", "SALES", "sales", 人们.经理.id);
  await 建人("市场", "SALES", "marketing_mgr");
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  忘掉企业版范围();
  渠道id = (await prisma.channel.create({ data: { name: "补充渠道", platform: "补充渠道", channelOwnerId: 人们.管理员.id } })).id;
  const 客户 = await prisma.customer.create({ data: { name: "编造客户补充", phone: "13900002222", salesOwnerId: 人们.销售.id, channelId: 渠道id } });
  for (const p of 造) {
    const 行 = await prisma.project.create({
      data: {
        name: p.名, customerId: 客户.id, ownerId: 人们.销售.id, creatorId: 人们[p.创建人].id, channelId: 渠道id, phase: "订单", node: "合同签订",
        amount: p.钱, currency: "CNY", contractAmount: p.合同, contractCurrency: p.合同币,
        ...(p.结算 ? { settleStatus: p.结算.s, settleAmount: p.结算.a, settleCurrency: p.结算.c } : {}),
      },
    });
    项目ids[p.键] = 行.id;
    await prisma.projectNodeLog.create({ data: { projectId: 行.id, userId: 人们.销售.id, kind: "node", fromPhase: "商机", fromNode: "合同审批", toPhase: "订单", toNode: "合同签订", at: new Date(86400_000 * 40) } });
  }
  // 对账用的另外三种（不挂渠道，渠道统计不受影响）：商机（订单金额不写）、异常状态的订单、无合同的历史成交老单
  const 另 = await prisma.customer.create({ data: { name: "编造客户对账", phone: "13900003333", salesOwnerId: 人们.销售.id } });
  const 另造 = [
    { 键: "商机", 名: "对账|商机", phase: "商机", node: "方案报价", 钱: 3341, 合同: null, 来源: null, 结局: null },
    { 键: "异常", 名: "对账|异常", phase: "订单", node: "生产备货", 钱: 3342, 合同: 4452, 来源: null, 结局: "异常状态" },
    { 键: "无合同", 名: "对账|无合同", phase: "订单", node: "生产备货", 钱: 3343, 合同: null, 来源: 历史成交无合同来源, 结局: null },
  ] as const;
  for (const p of 另造) {
    const 行 = await prisma.project.create({
      data: { name: p.名, customerId: 另.id, ownerId: 人们.销售.id, creatorId: 人们.销售.id, phase: p.phase, node: p.node, amount: p.钱, currency: "CNY", contractAmount: p.合同, contractCurrency: p.合同 != null ? "CNY" : null, source: p.来源, result: p.结局 },
    });
    项目ids[p.键] = 行.id;
  }
  忘掉企业版范围();
});
afterAll(async () => { await 写能力开关("finance-mgmt", undefined); vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

type 行们 = { 结果: Record<string, unknown>[] };
const 查项目行 = async (谁: 人) => ((await 跑("query_records", { 表: "项目", 取: 50 }, 谁)).data as unknown as 行们).结果;
const 找 = (rows: Record<string, unknown>[], 名: string) => rows.find((r) => r["项目名称"] === 名);

describe("首页 AI 通用查询（query_records 项目表）：开着每行带订单金额 / 币种 / 来源，和合计同一取法", () => {
  it("开着：三种来源各取对；订单币种跟来源走（结算美元）；金额、合同金额两列原样", async () => {
    await 切开(true);
    const rows = await 查项目行(人们.管理员);
    const 结算 = 找(rows, "补充|结算")!, 合同 = 找(rows, "补充|合同")!, 预计 = 找(rows, "补充|预计")!;
    expect(结算, JSON.stringify(rows[0])).toBeTruthy();
    expect([结算["订单金额"], 结算["订单币种"], 结算["金额来源"]]).toEqual([7773, "USD", "结算"]);
    expect([合同["订单金额"], 合同["订单币种"], 合同["金额来源"]]).toEqual([4443, "CNY", "合同"]);
    expect([预计["订单金额"], 预计["订单币种"], 预计["金额来源"]]).toEqual([3333, "CNY", "预计"]);
    expect(结算["商机金额"]).toBe(3331);
    expect(结算["合同金额"]).toBe(4442);
    // 多取来计算的列（如「来源」「结算金额」）不漏进结果
    for (const k of ["settleAmount", "settleCurrency", "settleStatus", "source", "结算金额"]) expect(结算[k], k).toBeUndefined();
    // 和合计一致：订单金额合计 = 逐行相加（按币种）
    const 合计 = ((await 跑("query_records", { 表: "项目", 取: 50 }, 人们.管理员)).data as unknown as { 订单金额合计: Record<string, number> }).订单金额合计;
    const 加: Record<string, number> = {};
    for (const r of rows.filter((x) => x["订单金额"] != null)) 加[String(r["订单币种"])] = (加[String(r["订单币种"])] ?? 0) + Number(r["订单金额"]);
    expect(合计).toEqual(加);
  });
  it("开着：商机、异常、无合同的行不写订单金额 / 币种 / 来源（异常、无合同带说明），逐行相加仍 = 合计（造数里这三种都有）", async () => {
    await 切开(true);
    const rows = await 查项目行(人们.管理员);
    const 商机 = 找(rows, "对账|商机")!, 异常 = 找(rows, "对账|异常")!, 无合同 = 找(rows, "对账|无合同")!;
    for (const r of [商机, 异常, 无合同]) {
      expect(r, "对账三行都要查得到").toBeTruthy();
      for (const k of ["订单金额", "订单币种", "金额来源"]) expect(r[k], `${String(r["项目名称"])} ${k}`).toBeUndefined();
    }
    expect(异常["金额说明"]).toMatch(/异常状态：不计业绩/);
    expect(无合同["数据来源"]).toMatch(/没有合同的老单：算订单个数，金额不计入合计/);
    expect(商机["金额说明"]).toBeUndefined();
    expect(商机["数据来源"]).toBeUndefined();
    // 多取来判的列不漏进结果（除非本来就是字段表里的列）
    for (const r of rows) for (const k of ["historyHideAt", "settleAmount", "settleStatus"]) expect(r[k], k).toBeUndefined();
    const 合计 = ((await 跑("query_records", { 表: "项目", 取: 50 }, 人们.管理员)).data as unknown as { 订单金额合计: Record<string, number> }).订单金额合计;
    const 加: Record<string, number> = {};
    for (const r of rows.filter((x) => x["订单金额"] != null)) 加[String(r["订单币种"])] = (加[String(r["订单币种"])] ?? 0) + Number(r["订单金额"]);
    expect(合计).toEqual(加);
    // 三行的钱（3341 / 3342 / 3343 / 4452）一个都没进合计
    expect(合计).toEqual({ USD: 7773 + 7774, CNY: 4443 + 3333 });
  });
  it("开着、只读创建人（市场建的）：自己那行没有订单金额 / 币种 / 来源，钱列全空，查回的数据里找不到任何一个钱数", async () => {
    await 切开(true);
    const 出 = await 跑("query_records", { 表: "项目", 取: 50 }, 人们.市场);
    const rows = (出.data as unknown as 行们).结果;
    const 只读 = 找(rows, "补充|只读");
    expect(只读, "创建人应能看到自己建的这一行").toBeTruthy();
    expect(String(只读!["订单金额"])).toMatch(/看不到/); // T-0632 第 2 轮：被遮行订单金额是「看不到」标记
    for (const k of ["订单币种", "金额来源"]) expect(只读![k], k).toBeUndefined();
    // 市场管理能合法看到另三个项目的钱（订单金额合计里有它们），所以只钉「只读」那一单的三个尾号一个都不许出现
    expect(JSON.stringify(出.data)).not.toMatch(/7774|4444|3334/);
  });
  it("关着：没有订单金额 / 订单币种 / 金额来源三个字段，其余字段和合计说法不变", async () => {
    await 切开(false);
    const rows = await 查项目行(人们.管理员);
    for (const r of rows) for (const k of ["订单金额", "订单币种", "金额来源"]) expect(r[k], k).toBeUndefined();
    expect(找(rows, "补充|结算")!["商机金额"]).toBe(3331);
  });
});

describe("渠道统计「累计成交」", () => {
  const 渠道们 = () => [{ id: 渠道id, createdAt: new Date(0), endDate: null }];
  const 今 = new Date(86400_000 * 100);
  it("开着：结算 7773 美元、合同 4443 / 预计 3333 人民币；创建人那单也算（渠道统计不分人）", async () => {
    await 切开(true);
    const s = (await 作为(人们.管理员, () => 读渠道统计(渠道们(), 今)))[渠道id];
    const 币 = Object.fromEntries(s.累计成交.map((x) => [x.币种, x.合计]));
    expect(币).toEqual({ USD: 7773 + 7774, CNY: 4443 + 3333 });
  });
  it("关着：和改前一样，按合同优先、无结算（结算那单取合同 4442、只读那单取 4444）", async () => {
    await 切开(false);
    const s = (await 作为(人们.管理员, () => 读渠道统计(渠道们(), 今)))[渠道id];
    const 币 = Object.fromEntries(s.累计成交.map((x) => [x.币种, x.合计]));
    expect(币).toEqual({ CNY: 4442 + 4443 + 3333 + 4444 });
  });
});

describe("提成卡成交金额", () => {
  const 卡 = async (谁: 人, 键: string) => {
    const p = await prisma.project.findUniqueOrThrow({ where: { id: 项目ids[键] } });
    return 作为(谁, async () => 读项目提成(谁, p, [], await 读组织(), () => "某人", prisma));
  };
  it("开着：已确认结算 = 结算金额 + 美元 + 来源「结算」；合同、预计各取各的", async () => {
    await 切开(true);
    const a = await 卡(人们.管理员, "结算");
    expect([a?.成交金额, a?.币种, a?.成交来源]).toEqual([7773, "USD", "结算"]);
    const b = await 卡(人们.管理员, "合同");
    expect([b?.成交金额, b?.币种, b?.成交来源]).toEqual([4443, "CNY", "合同"]);
    const c = await 卡(人们.管理员, "预计");
    expect([c?.成交金额, c?.币种, c?.成交来源]).toEqual([3333, "CNY", "预计"]);
  });
  it("关着：合同优先、不带来源字段（和改前一样）", async () => {
    await 切开(false);
    const a = await 卡(人们.管理员, "结算");
    expect([a?.成交金额, a?.币种]).toEqual([4442, "CNY"]);
    expect(a && "成交来源" in a).toBe(false);
  });
});

describe("查询次数：开着读项目列表最多比关着多 1 句（结算那一支的分组），且不随行数涨", () => {
  const 数 = async (谁: 人) => {
    记.句 = []; 记.开 = true; await 都等齐(记.们, 记.句); 记.句 = [];
    try { await 作为(谁, () => 读项目列表(谁, { pageSize: "100" }, 公海超时收回)); await 都等齐(记.们, 记.句); return 记.句.length; } finally { 记.开 = false; }
  };
  for (const 角色 of ["销售", "管理员"]) {
    it(`${角色}：开着句数 ≤ 关着句数 + 1`, async () => {
      await 切开(false); await 数(人们[角色]); // 预热（组织、设置缓存）
      const 关 = await 数(人们[角色]);
      await 切开(true); await 数(人们[角色]);
      const 开 = await 数(人们[角色]);
      expect(关).toBeGreaterThan(0);
      expect(开).toBeLessThanOrEqual(关 + 1); // 实测：开着多 1 句（看板合计多一支结算的分组），关着与改前同数（关着的绝对数由 ent-board-per-column / ent-cust-detail-queries 钉）
    });
  }
});
