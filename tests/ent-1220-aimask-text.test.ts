/**
 * T-0632 金额被遮时首页 AI 的说法：取数工具回「看不到（权限）」标记，不是 0 / null（AI 会说成「没填」）。
 * 只改说法，不改谁能看。真实库、真实取数，数据全是编的。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOLS, query_records说明 } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string, role = "SALES"): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const ctx = (u: 人) => ({ userId: u.id, userName: u.name, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] as never[] });
const 用 = (name: string) => TOOLS.find((x) => x.name === name)!;

const 遮额 = 123457;
const 自额 = 654321;
let 市管: 人, 销管: 人;

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  销管 = await 造人("smgr", "sales_mgr");
  const 销售 = await 造人("sale", "sales", 销管.id);
  市管 = await 造人("shiguan", "marketing_mgr");
  const 下 = await 造人("xiaji", "market", 市管.id);
  const 客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  const 基 = { customerId: 客户, phase: "订单", node: "生产备货", currency: "CNY" };
  await prisma.project.create({ data: { ...基, name: "下建销售负责", ownerId: 销售.id, creatorId: 下.id, amount: 遮额 } });
  await prisma.project.create({ data: { ...基, name: "下建下负责", ownerId: 下.id, creatorId: 下.id, amount: 自额 } });
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

type 项 = Record<string, unknown>;
describe("list_projects：金额遮的项目回「看不到」标记", () => {
  it("遮的那条订单金额是标记不是 0；别的条数字照常；合计说明写明几项看不到", async () => {
    const r = await 以(市管, () => 用("list_projects").run({}, ctx(市管)));
    const d = r.data as { 项目: 项[]; 订单金额合计?: Record<string, number>; 订单金额合计说明?: string };
    const 遮 = d.项目.find((p) => p["名称"] === "下建销售负责")!;
    const 钱 = JSON.stringify(遮["订单金额"] ?? 遮["订单金额（合同优先）"]);
    expect(钱).toMatch(/看不到/);
    expect(遮["订单金额"] ?? 遮["订单金额（合同优先）"]).not.toBe(0);
    const 自 = d.项目.find((p) => p["名称"] === "下建下负责")!;
    expect(自["订单金额"] ?? 自["订单金额（合同优先）"]).toBe(自额);
    expect(d.订单金额合计?.CNY).toBe(自额);
    expect(d.订单金额合计说明).toMatch(/1 个.*看不到.*不计入/);
    expect(JSON.stringify(d)).not.toMatch(/123,?457/);
  });
  it("销售管理对照：没有标记", async () => {
    const r = await 以(销管, () => 用("list_projects").run({}, ctx(销管)));
    expect(JSON.stringify(r.data)).not.toMatch(/看不到/);
  });
});

describe("query_records：金额遮的项目回标记不是 null", () => {
  it("金额列是「看不到」，说明里有 N 项看不到、合计不含", async () => {
    const r = await 以(市管, () => 用("query_records").run({ 表: "项目", 字段: ["名称", "金额"] }, ctx(市管)));
    const s = JSON.stringify(r.data);
    expect(s).toMatch(/看不到/);
    expect(s).not.toMatch(/123,?457/);
    expect(s).not.toMatch(/"金额":null/);
  });
});

describe("工具说明里写明标记含义", () => {
  it("list_projects / query_records 说明", () => {
    expect(用("list_projects").description).toMatch(/看不到/);
    expect(query_records说明(true)).toMatch(/看不到/);
    expect(用("query_records").description).toMatch(/看不到/);
  });
});

/* ---- 第 2 轮：「看不到」的项数 N 要和合计同口径（全量、只数进合计的订单），不是只数列出 / 取到的行 ---- */
const 多遮数 = 34; // 加上上面那一个，共 35 个被遮订单
const 说 = (v: unknown) => JSON.stringify(v);
describe("看不到的项数按全量数（35 个被遮订单）", () => {
  beforeAll(async () => {
    const 下 = (await prisma.user.findUniqueOrThrow({ where: { email: "xiaji@x" } })).id;
    const 销售 = (await prisma.user.findUniqueOrThrow({ where: { email: "sale@x" } })).id;
    const 客户 = (await prisma.customer.findFirstOrThrow({ where: { name: "编造客户" } })).id;
    for (let i = 0; i < 多遮数; i++) await prisma.project.create({ data: { customerId: 客户, phase: "订单", node: "生产备货", currency: "CNY", name: `多遮${i}`, ownerId: 销售, creatorId: 下, amount: 100 + i } });
    // 每个订单一条「进订单」留痕，query_metric 的签约金额才数得到
    for (const p of await prisma.project.findMany({ where: { phase: "订单" }, select: { id: true } }))
      await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 下, kind: "node", fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货", at: new Date(1_700_000_000_000) } }); // 固定时刻，不用真实今天
    忘掉企业版范围();
  });
  it("list_projects 不带关键词：合计说明写「有 35 个」（只列 30 个）", async () => {
    const r = await 以(市管, () => 用("list_projects").run({}, ctx(市管)));
    const d = r.data as { 项目: 项[]; 订单金额合计说明?: string };
    expect(d.项目.length).toBe(30);
    expect(d.订单金额合计说明).toMatch(/有 35 个项目的金额您看不到/);
  });
  it("query_records 取 5 条：金额说明写「有 35 个」", async () => {
    const r = await 以(市管, () => 用("query_records").run({ 表: "项目", 字段: ["名称", "金额"], 取: 5 }, ctx(市管)));
    expect(说(r.data)).toMatch(/有 35 个项目的金额您看不到/);
  });
  it("query_metric 签约金额：合计旁写「另有 35 项您看不到，没算进来」", async () => {
    const r = await 以(市管, () => 用("query_metric").run({ metric: "contract_amount", groupBy: null }, ctx(市管)));
    const s = 说(r.data);
    expect(s).toMatch(/另有 35 项您看不到，没算进来/);
    expect(s).not.toMatch(/123,?457/);
  });
  it("财务管理开着：query_records 没选金额列，被遮行也有订单金额标记", async () => {
    await 写能力开关("finance-mgmt", true);
    try {
      const r = await 以(市管, () => 用("query_records").run({ 表: "项目", 字段: ["名称"], 取: 50 }, ctx(市管)));
      const 行 = (r.data as { 结果: 项[] }).结果.find((x) => Object.values(x).includes("下建销售负责"))!;
      expect(行, "取到被遮的行").toBeTruthy();
      expect(说(行["订单金额"])).toMatch(/看不到/);
    } finally { await 写能力开关("finance-mgmt", undefined); 清能力缓存(); }
  });
  it("被遮的全在最近 30 个之外时仍写「有 35 个」", async () => {
    const 下 = (await prisma.user.findUniqueOrThrow({ where: { email: "xiaji@x" } })).id;
    const 客户 = (await prisma.customer.findFirstOrThrow({ where: { name: "编造客户" } })).id;
    for (let i = 0; i < 31; i++) await prisma.project.create({ data: { customerId: 客户, phase: "订单", node: "生产备货", currency: "CNY", name: `自己的${i}`, ownerId: 下, creatorId: 下, amount: 10 } });
    忘掉企业版范围();
    const r = await 以(市管, () => 用("list_projects").run({}, ctx(市管)));
    const d = r.data as { 项目: 项[]; 订单金额合计说明?: string };
    expect(d.项目.some((p) => 说(p["订单金额"] ?? p["订单金额（合同优先）"]).includes("看不到"))).toBe(false);
    expect(d.订单金额合计说明).toMatch(/有 35 个项目的金额您看不到/);
  });
});
