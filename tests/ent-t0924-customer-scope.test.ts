/**
 * T-0924：外贸销售问「我现在一共有多少位客户」，query_metric 数的是看得到的全部（含公海、自己建别人负责的），答成「都是您负责范围内的」。
 * 钉：问自己的只数本人负责、不在公海的；别的问法数全部，但按归属分开列。名字是编的，时刻是注入的。
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 统计起算key, 起算说明话 } from "@/lib/enterprise/stats-start-pure";
import { TOOLS } from "@/lib/agent/tools";
import type { ToolContext } from "@/lib/agent/tool-context";
import { resetDb } from "./reset";
import { 北京日期 } from "./helpers/beijing-date";

const 现在 = new Date(1_700_013_600_000); // 2023-11 里的一刻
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
  expect(r.summary).not.toContain("已隐藏"); // 没有隐藏客户：不写那半句
});

it("名下 0 位、这段时间 0 位：照样只算自己的，rows 写 0、照附按归属；查表也答 0 位，不说没找到", async () => {
  await prisma.customer.updateMany({ where: { salesOwnerId: 我 }, data: { createdAt: new Date(现在.getTime() - 90 * 86_400_000) } });
  const 月 = await 跑("query_metric", { metric: "customers_count", from: "2023-11-01" }, "我这个月新增了多少客户");
  expect(月.data.rows.map((r) => r.value)).toEqual([0]);
  expect(月.data.按归属).toEqual({ ...归属, 我负责的: 0 });
  const 表 = await 跑("query_records", { 表: "客户", 只计数: true, 条件: [{ 字段: "建档时间", 运算: "晚于", 值: "2023-11-01" }] }, "我这个月新增了多少客户");
  expect(表.data.总数).toBe(0);
  await prisma.customer.updateMany({ where: { salesOwnerId: 我 }, data: { salesOwnerId: 他 } });
  忘掉企业版范围();
  const 全 = await 跑("query_metric", { metric: "customers_count" }, "我名下有多少客户");
  expect(全.data.rows.map((r) => r.value)).toEqual([0]);
  expect(全.summary).toContain("只算我负责的");
  expect((全.data.按归属 as Record<string, number>).公海).toBe(3);

  vi.stubEnv("LLM_API_KEY", "test-key"); vi.stubEnv("LLM_BASE_URL", "https://relay.example.com/v1"); vi.stubEnv("LLM_MODEL", "main-model"); vi.stubEnv("LLM_FALLBACK_MODEL", "");
  let 次 = 0;
  vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
    if ((JSON.parse(String(init.body)) as { stream?: boolean }).stream) return new Response(`data: ${JSON.stringify({ choices: [{ delta: { content: "没有找到" }, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`, { headers: { "content-type": "text/event-stream" } });
    const 调 = 次++ === 0 ? { tool_calls: [{ id: "c1", type: "function", function: { name: "query_records", arguments: JSON.stringify({ 表: "客户", 只计数: true }) } }] } : {};
    return Response.json({ choices: [{ message: { content: "", ...调 }, finish_reason: "stop" }] });
  });
  const { runAgent } = await import("@/lib/agent/run");
  const r = await 以谁的身份(我, () => runAgent({ question: "我名下有多少客户", 原话: "我名下有多少客户", user: { id: 我, name: `名${我}` }, b } as never, {}));
  vi.unstubAllGlobals();
  expect(r.text).toContain("0 位");
  expect(r.text).not.toContain("未找到");
});

it("设了数据核算起始时间、名下算出 0 位：答话带上从哪天起算；没设的不带", async () => {
  await prisma.customer.updateMany({ where: { salesOwnerId: 我 }, data: { createdAt: new Date(现在.getTime() - 90 * 86_400_000) } });
  const 日 = 北京日期(-30);
  await setSetting(统计起算key, 日);
  invalidateSettingsCache(); 忘掉企业版范围();
  const 查 = async (条件?: unknown[]) => (await 跑("query_records", { 表: "客户", 只计数: true, ...(条件 ? { 条件 } : {}) }, "我名下有多少客户")).data;
  const 有 = await 查();
  expect(有.总数).toBe(0);
  expect(有.本人零位).toBe(`您负责的客户有 0 位（不含公海）${起算说明话(日)}。`);
  expect(有.本人零位).toContain(日);
  expect((await 查([{ 字段: "建档时间", 运算: "晚于", 值: 日 }])).本人零位).toContain(起算说明话(日));
  await setSetting(统计起算key, "");
  await prisma.customer.updateMany({ where: { salesOwnerId: 我 }, data: { salesOwnerId: 他 } });
  invalidateSettingsCache(); 忘掉企业版范围();
  expect((await 查()).本人零位).toBe("您负责的客户有 0 位（不含公海）。");
});

it("按归属里的公海和公海页同数：别线公海不数、默认隐藏的历史导入不数并写明几位", async () => {
  const 建公海 = (name: string, bizLine: string) => prisma.customer.create({ data: { name, phone: "", createdAt: 现在, bizLine, salesOwnerId: 他, pool: { create: { userId: 他, reason: "" } } } });
  await 建公海("编造别线", "内贸");
  const 藏 = await 建公海("编造历史导入", "外贸");
  await prisma.project.create({ data: { name: "编造项目", customerId: 藏.id, ownerId: 他, creatorId: 他, pooledAt: new Date(现在.getTime() - 1000), historyHideAt: 现在 } });
  await setSetting("enterprise.pool_by_line.on", true);
  invalidateSettingsCache(); 忘掉企业版范围();
  const r = await 跑("query_metric", { metric: "customers_count" }, "一共有多少位客户");
  expect(r.data.rows[0].value).toBe(6);
  expect(r.summary).toContain("含同事负责的和公海；不含已隐藏的 1 位");
  expect(r.data.按归属).toEqual(归属);
  expect(r.data.客户口径).toContain("总数只按 rows 说");
  expect(r.data.客户口径).toContain("不含已隐藏的 1 位");
  const 分 = await 跑("query_metric", { metric: "customers_count", groupBy: "channel" }, "按渠道看客户有多少");
  expect(分.data.rows.reduce((n, x) => n + x.value, 0)).toBe(6);
  // 问自己的不变
  const 己 = await 跑("query_metric", { metric: "customers_count" }, "我有几个客户");
  expect(己.data.rows[0].value).toBe(2);
  expect(己.summary).not.toContain("已隐藏");
  // 教练、销售管理同样不含隐藏
  for (const bizRole of ["coach", "sales_mgr"] as const) {
    await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole } });
    忘掉企业版范围();
    const x = await 跑("query_metric", { metric: "customers_count" }, "一共有多少位客户");
    const 格 = x.data.按归属 as Record<string, number>;
    expect(x.data.rows[0].value, bizRole).toBe(Object.values(格).reduce((n, v) => n + v, 0));
    expect(x.summary, bizRole).toContain("不含已隐藏的 1 位");
  }
  await prisma.entMember.update({ where: { userId: 我 }, data: { bizRole: "sales" } });
  忘掉企业版范围();
  // 按名字找那一位：要全部公海时照旧找得到
  const 名 = await 跑("search_customers", { scope: "pool", query: "编造历史导入", hist: true }, "帮我找编造历史导入");
  expect(名.data.total).toBe(1);
  // 不给范围、给 all：企业版认成本人名下，本来就不含公海（也就不含隐藏）
  expect((await 跑("search_customers", { scope: "all", createdFrom: "2023-01-01" }, "一共有多少客户")).data.total).toBe(2);
  expect((await 跑("search_customers", { scope: "pool" }, "公海有多少")).summary).toContain("不含已隐藏的 1 位");
});

it("历史客户已归了同事、不在公海：总数照算，等于几格之和", async () => {
  const c = await prisma.customer.create({ data: { name: "编造已归人", phone: "", createdAt: 现在, bizLine: "外贸", salesOwnerId: 我 } });
  await prisma.project.create({ data: { name: "编造老项目", customerId: c.id, ownerId: 我, creatorId: 我, pooledAt: new Date(现在.getTime() - 1000), historyHideAt: 现在 } });
  const r = await 跑("query_metric", { metric: "customers_count" }, "一共有多少位客户");
  const 格 = r.data.按归属 as Record<string, number>;
  expect(r.data.rows[0].value).toBe(7);
  expect(Object.values(格).reduce((n, v) => n + v, 0)).toBe(7);
  expect(r.summary).not.toContain("已隐藏");
});

it.each(["系统管理员", "只读账号"])("%s问一共：两条线的公海都算，历史导入默认隐藏的不算", async (身份) => {
  const 建公海 = (name: string, bizLine: string) => prisma.customer.create({ data: { name, phone: "", createdAt: 现在, bizLine, salesOwnerId: 他, pool: { create: { userId: 他, reason: "" } } } });
  await 建公海("编造别线", "内贸");
  const 藏 = await 建公海("编造历史导入", "外贸");
  await prisma.project.create({ data: { name: "编造项目", customerId: 藏.id, ownerId: 他, creatorId: 他, pooledAt: new Date(现在.getTime() - 1000), historyHideAt: 现在 } });
  await setSetting("enterprise.pool_by_line.on", true);
  await prisma.user.create({ data: { id: "t0924_boss", name: 身份, email: "t0924_boss@example.invalid", role: "ADMIN", title: "", password: "x" } });
  await prisma.entMember.create({ data: { userId: "t0924_boss", bizRole: 身份 === "只读账号" ? "admin" : "director" } });
  invalidateSettingsCache(); 忘掉企业版范围();
  const r = await 跑("query_metric", { metric: "customers_count" }, "一共有多少位客户", "t0924_boss");
  expect(r.data.rows[0].value).toBe(7);
  expect(r.summary).toContain("不含已隐藏的 1 位");
});

it("查客户表数数、没问自己：写明不含公海；查公海表不写", async () => {
  const r = await 跑("query_records", { 表: "客户", 只计数: true }, "一共有多少位客户");
  expect(r.data.总数).toBe(3);
  expect(r.summary).toContain("不含公海");
  expect((await 跑("query_records", { 表: "公海", 只计数: true }, "公海有多少")).summary).not.toContain("不含公海");
});

it("哪些话算问自己的", async () => {
  const { 问的是我的客户 } = await import("@/lib/agent/customer-scope");
  for (const s of [
    "我现在一共有多少位客户", "我名下几个客户", "我负责的客户有多少", "我想知道我有多少客户", "我这个月新增了多少客户", "我有多少客户", "我名下有多少客户？", "我手上有几位客户", "我手里的客户有多少", "我这边有多少客户",
    "我的客户总数是多少", "帮我查一下我有多少客户", "请问我自己现在有多少个客户", "本人名下客户数量", "我查一下我有多少客户", "我有几家客户", "我有多少家客户",
  ]) expect.soft(问的是我的客户(s), s).toBe(true);
  const 谁们 = ["我线上", "我这条线", "我业务线", "我区域", "我管的", "我管理的", "我带的人", "我带的销售", "我底下", "我的销售", "我徒弟", "我和张三一共", "张三和我一共", "我看张三", "我问下张三", "不是我负责的", "不归我负责的", "我不负责的", "除我以外", "除了我", "我查一下", "我看看", "我看下系统里一共", "我协作的", "我参与的", "我跟进过的", "我加的", "我上传的"];
  for (const s of [
    ...谁们.flatMap((w) => [`${w}有多少客户`, `${w}客户有多少`, `${w}现在一共有多少位客户`]),
    "帮我查一下有多少客户", "告诉我客户总数", "告诉我有多少客户", "我想知道有多少客户", "我们有多少客户", "我能看到多少客户", "公海有多少客户", "我建的客户有几个", "我下属有多少客户", "", undefined,
    "我家有多少客户", "我家一共有多少客户", "我家客户总数", "你我一共多少客户", "你我名下客户一共多少",
  ]) expect.soft(问的是我的客户(s), String(s)).toBe(false);
});
