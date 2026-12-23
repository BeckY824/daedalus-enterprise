/**
 * T-0976：公海页筛出来 0 行时，X³ 的「当前页范围」条件是空的「或」，叠进 AND 被 Prisma 丢掉，变成不限。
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
import { 认页面 } from "@/lib/ai-context-page";
import { 补筛选句 } from "@/lib/agent/pool-line-note";
import { TOOLS } from "@/lib/agent/tools";
import type { ToolContext } from "@/lib/agent/tool-context";
import { resetDb } from "./reset";

const 现在 = new Date(1_700_013_600_000);
const 我 = "t0976_me", 同事 = "t0976_other", 总 = "t0976_boss";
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
const 空筛 = { keyword: "编造查无此名" };
const 页面 = (f: Record<string, string>) => { const { 筛选, 名单 } = 公海页读参(读公海页筛(f), false); return 以谁的身份(我, () => 读公海页(人(我), 筛选, 1, 30, 名单)); };

it("前提：这个筛选在公海页上是 0 行", async () => {
  expect((await 页面(空筛)).总数).toBe(0);
});
it("pool-page-scope.ts:138 客户条件：页面 0 行，按本页数、列都该是 0", async () => {
  for (const 参 of [{ 表: "客户", 按本页: true }, { 表: "公海" }]) expect.soft((await 问("query_records", { ...参, 只计数: true }, 空筛)).data.总数, 参.表).toBe(0);
  const r = await 问("search_customers", {}, 空筛);
  expect.soft([r.data.total, r.名们], "search_customers").toEqual([0, []]);
  expect.soft((await 问("search_customers", { query: "华东" }, 空筛)).data.total, "叠关键词").toBe(0);
});
it("pool-page-scope.ts:139 项目条件：页面 0 行，按本页的项目该是 0 个", async () => {
  expect.soft((await 问("query_records", { 表: "项目", 只计数: true, 按本页: true }, 空筛)).data.总数, "query_records").toBe(0);
  expect.soft(((await 问("list_projects", { pooled: true }, 空筛)).data.项目 ?? []).map((p) => p.名称), "list_projects").toEqual([]);
});
