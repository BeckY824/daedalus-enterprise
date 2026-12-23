/**
 * T-0924：外贸销售问「我现在一共有多少位客户」，query_metric 数的是看得到的全部（含公海、自己建别人负责的），答成「都是您负责范围内的」。
 * 钉：问自己的只数本人负责、不在公海的；别的问法数全部，但按归属分开列。名字是编的，时刻是注入的。
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOLS } from "@/lib/agent/tools";
import type { ToolContext } from "@/lib/agent/tool-context";
import { resetDb } from "./reset";

const 现在 = new Date(1_700_013_600_000);
const 我 = "t0924_me", 他 = "t0924_other";
const b = { ...DEFAULT_BUSINESS, projectMode: true };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("business", { projectMode: true });
  for (const id of [我, 他]) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@example.invalid`, role: "SALES", title: "", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales", line: "外贸" } });
  }
  const 建 = (name: string, salesOwnerId: string, 多: object = {}) => prisma.customer.create({ data: { name, phone: "", createdAt: 现在, bizLine: "外贸", salesOwnerId, ...多 } });
  await 建("编造一", 我); await 建("编造二", 我);
  await 建("编造我建他负责", 他, { creator: { create: { userId: 我 } } });
  for (const n of ["甲", "乙", "丙"]) await 建(`编造公海${n}`, 他, { pool: { create: { userId: 他, reason: "" } } });
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 跑 = (名: string, args: Record<string, unknown>, 问题: string, 谁 = 我) => {
  const ctx = { userId: 谁, userName: `名${谁}`, b, recordOffset: 0, proposals: [], 问题 } as ToolContext;
  return 以谁的身份(谁, async () => { const r = await TOOLS.find((t) => t.name === 名)!.run(args, ctx); return { summary: r.summary, data: r.data as Record<string, unknown> & { rows: { value: number }[] } }; });
};
const 归属 = { 我负责的: 2, "同事或下属负责的（我看得到）": 1, 公海: 3 };

it("问自己有多少位：只数我负责的，和客户列表同数", async () => {
  const 问 = "我现在一共有多少位客户";
  const r = await 跑("query_metric", { metric: "customers_count" }, 问);
  expect(r.data.rows[0].value).toBe(2);
  expect(r.data.按归属).toEqual(归属);
  expect(r.summary).toContain("只算我负责的");
  expect((await 跑("search_customers", { scope: "mine" }, 问)).data.total).toBe(2);
  expect((await 跑("query_records", { 表: "客户", 只计数: true }, 问)).data.总数).toBe(2);
});

it("没说是自己的：数看得到的全部，写明含公海、分开列", async () => {
  const r = await 跑("query_metric", { metric: "customers_count" }, "一共有多少位客户");
  expect(r.data.rows[0].value).toBe(6);
  expect(r.data.按归属).toEqual(归属);
  expect(r.data.客户口径).toContain("不能说成");
});

it("哪些话算问自己的", async () => {
  const { 问的是我的客户 } = await import("@/lib/agent/customer-scope");
  for (const s of ["我现在一共有多少位客户", "我名下几个客户", "我负责的客户有多少", "我想知道我有多少客户", "我这个月新增了多少客户"]) expect.soft(问的是我的客户(s), s).toBe(true);
  for (const s of ["帮我查一下有多少客户", "告诉我客户总数", "我想知道有多少客户", "我们有多少客户", "我能看到多少客户", "公海有多少客户", "我建的客户有几个", "我下属有多少客户", "", undefined]) expect.soft(问的是我的客户(s), String(s)).toBe(false);
});
