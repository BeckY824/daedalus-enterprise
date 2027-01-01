/**
 * T-0828：在公海页问 X³「页面上这些是哪些」，工具用的范围 = 页面上那份（池、关键词、别的筛选），别线公海客户不列；认不出的筛选说明没算进来。
 * 名字全是编的；时刻是注入的。
 */
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";

const 登录 = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));

import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 读公海页筛, 公海页读参 } from "@/app/(app)/pool/filters";
import { 公海筛选说法, 收公海页面筛选 } from "@/lib/ai-page-filters";
import { 认页面 } from "@/lib/enterprise/ai-context-page";
import { 补筛选句 } from "@/lib/agent/pool-line-note";
import { TOOLS } from "@/lib/agent/tools";
import type { ToolContext } from "@/lib/agent/tool-context";
import { resetDb } from "./reset";

const 现在 = new Date(1_700_013_600_000);
const 我 = "t0828_me", 同事 = "t0828_other", 总 = "t0828_boss";
const 人 = (id: string) => ({ id, name: `名${id}`, email: `${id}@example.invalid`, role: "SALES", title: "", avatar: null });

async function 公海客户(名: string, 线: string, 阶段: string | null) {
  const c = await prisma.customer.create({ data: { name: 名, phone: "", bizLine: 线, salesOwnerId: 总, pool: { create: { userId: 总, reason: "" } } } });
  if (阶段) await prisma.project.create({ data: { name: `${名}的项目`, customerId: c.id, ownerId: 总, creatorId: 总, phase: 阶段, node: "潜客培育" } });
  return c.id;
}
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("business", { projectMode: true });
  await setSetting(公海按线开关key, true);
  for (const [id, bizRole] of [[我, "sales"], [同事, "sales"], [总, "director"]] as const) {
    await prisma.user.create({ data: { ...人(id), avatar: undefined, password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole, line: bizRole === "sales" ? "内贸" : null } });
  }
  await 公海客户("编造华东一", "内贸", "订单");
  await 公海客户("编造华东二", "内贸", "线索");
  await 公海客户("编造华东三", "外贸", "订单");
  await 公海客户("编造华南四", "内贸", "订单");
  // 客户归同事、只有项目在公海的（客户池）；他名下另一个项目不在公海
  const c = await prisma.customer.create({ data: { name: "编造华北五", phone: "", bizLine: "内贸", salesOwnerId: 同事 } });
  await prisma.project.create({ data: { name: "华北放出来的", customerId: c.id, ownerId: 总, creatorId: 同事, phase: "商机", node: "潜客培育", pooledAt: 现在 } });
  await prisma.project.create({ data: { name: "华北手上的", customerId: c.id, ownerId: 同事, creatorId: 同事, phase: "商机", node: "潜客培育" } });
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

type 答 = { summary: string; data: { total: number; 总数: number; customers: { name?: string; 项目?: string }[]; 没算进来的筛选?: string[]; 项目?: { 名称: string }[] } };
async function 问(名: string, 参: Record<string, unknown>, 公海筛选?: Record<string, string>) {
  登录.user = 人(我);
  const ctx = { userId: 我, userName: 我, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [], 页面: "公海", 公海筛选 } as ToolContext;
  const r = (await 以谁的身份(我, () => TOOLS.find((t) => t.name === 名)!.run(参, ctx))) as unknown as 答;
  return { ...r, ctx, 名们: r.data.customers?.map((c) => c.name ?? c.项目) };
}
const 页面 = (f: Record<string, string>) => { const { 筛选, 名单 } = 公海页读参(读公海页筛(f), false); return 以谁的身份(我, () => 读公海页(人(我), 筛选, 1, 30, 名单)); };

it("订单池 + 关键词：页面 1 行，X³ 也只答这 1 位；模型怎么给范围、把关键词又抄一遍都一样", async () => {
  const f = { attr: "订单池", keyword: "华东" };
  expect((await 页面(f)).行.map((r) => r.客户名)).toEqual(["编造华东一"]);
  for (const 参 of [{}, { scope: "pool" }, { query: "华东" }, { query: "编造" }, { scope: "pool", query: "华东一" }]) {
    const r = await 问("search_customers", 参, f);
    expect.soft([r.data.total, r.名们], JSON.stringify(参)).toEqual([1, ["编造华东一"]]);
  }
  for (const 表 of ["客户", "公海", "项目"]) expect.soft((await 问("query_records", { 表, 只计数: true, ...(表 === "公海" ? {} : { 按本页: true }) }, f)).data.总数, 表).toBe(1);
});
it("每个池都和页面同一份；没筛时也照页面，别线公海客户不列", async () => {
  for (const f of [{}, { attr: "线索池" }, { attr: "商机池" }, { attr: "订单池" }, { attr: "客户池" }, { sort: "created" }] as Record<string, string>[]) {
    const 页 = await 页面(f), r = await 问("search_customers", { scope: "pool" }, f);
    expect.soft([r.data.total, r.名们], JSON.stringify(f)).toEqual([页.总数, 页.行.map((x) => x.客户名 ?? x.项目名)]);
    expect.soft(JSON.stringify(r)).not.toContain("华东三");
  }
});
it("客户池：只认放在公海的那个项目，客户名下别的项目不算这一页的", async () => {
  const r = await 问("list_projects", { pooled: true }, { attr: "客户池" });
  expect.soft(r.data.项目!.map((p) => p.名称)).toEqual(["华北放出来的"]);
  expect.soft((await 问("query_records", { 表: "项目", 只计数: true, 按本页: true }, { attr: "客户池" })).data.总数).toBe(1);
  expect.soft((await 问("list_projects", { pooled: true }, { attr: "订单池", keyword: "华南" })).data.项目).toEqual([]);
});
it("明说看我负责的：不套公海页的筛选", async () => {
  await prisma.customer.create({ data: { name: "编造我的", phone: "", bizLine: "内贸", salesOwnerId: 我 } });
  expect((await 问("search_customers", { scope: "mine" }, { attr: "订单池" })).名们).toEqual(["编造我的"]);
});
it("认不出、用不了的筛选：不当没有，记下来由程序说明", async () => {
  const r = await 问("search_customers", {}, { attr: "没有这个池", poolTag: "1", 怪参数: "x", keyword: "华南" });
  expect.soft(r.名们).toEqual(["编造华南四"]);
  expect.soft(r.data.没算进来的筛选).toEqual(["公海属性", "导入后未沟通即退回", "怪参数"]);
  expect.soft((await 问("query_records", { 表: "客户", 只计数: true, 按本页: true }, { 怪参数: "x" })).ctx.没算进来的筛选).toEqual(["怪参数"]);
  expect.soft(补筛选句("一共 1 位。", ["公海属性"])).toBe("一共 1 位。\n\n页面上的「公海属性」这个筛选没算进来。");
});
it("筛出来太多：总数照页面答，叠条件时明说做不了，不拿全库的数顶上", async () => {
  await prisma.customer.createMany({ data: Array.from({ length: 401 }, (_, i) => ({ id: `t0828_${i}`, name: `编造很多${i}`, phone: "", bizLine: "内贸", salesOwnerId: 总 })) });
  await prisma.customerPool.createMany({ data: Array.from({ length: 401 }, (_, i) => ({ customerId: `t0828_${i}`, userId: 总, reason: "" })) });
  const f = { keyword: "很多" };
  expect.soft((await 问("search_customers", {}, f)).data.total).toBe(401);
  await expect(问("query_records", { 表: "客户", 只计数: true, 按本页: true }, f)).rejects.toThrow("筛出 401 条");
});
it("浏览器这头：公海页的筛选原样带上，编号不露；叫法和页面认的键一一对应", () => {
  expect(Object.keys(读公海页筛({})).filter((k) => k !== "sort").sort()).toEqual(Object.keys(公海筛选说法).sort());
  const r = 认页面("/pool", new URLSearchParams("attr=订单池&keyword=华东&channelId=ch_1&page=2&怪参数=x"), null, []);
  expect.soft(r?.标签).toBe("公海，筛了公海属性 订单池、关键词 华东、客户来源、怪参数");
  expect.soft(r?.提示).not.toContain("ch_1");
  expect.soft(r?.范围?.公海筛选).toEqual({ attr: "订单池", keyword: "华东", channelId: "ch_1", 怪参数: "x" });
  expect.soft(认页面("/pool", null)?.范围?.公海筛选).toEqual({});
  expect.soft(收公海页面筛选({ attr: "订单池", page: "2" })).toEqual({ attr: "订单池" });
  for (const 坏 of [null, [], { attr: 1 }, { attr: "长".repeat(2001) }]) expect.soft(收公海页面筛选(坏)).toBeNull();
});
