/** T-1457 首页「名称待补」点进客户列表（真 customers/page.tsx）：只按客户名开头认，列表、全选、导出同一批。名字全是编的 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
  看法: "" as string,
  在请求: false,
}));
vi.mock("next/headers", async (原) => ({
  ...(await 原<object>()),
  cookies: async () => {
    if (!mocks.在请求) throw new Error("不在请求里");
    return { get: (k: string) => (k === "customers-view" && mocks.看法 ? { name: k, value: mocks.看法 } : undefined) };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/customers/CustomersView", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPending", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPendingLazy", () => ({ default: () => null }));

// 企业版导出只给总管理员，这里只验导出认不认这个筛选，权限放开
vi.mock("@/lib/enterprise/import-perm", async (原) => ({ ...(await 原<object>()), 能导入导出: async () => true }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import CustomersPage from "@/app/(app)/customers/page";
import { 取全部客户ids } from "@/app/(app)/customers/actions";

import { 开始完整导出 } from "@/app/(app)/customers/export-action";
import { 数待补名, 待补名列表 } from "@/lib/enterprise/name-todo";
import { 页面范围条件 } from "@/lib/agent/pool-page-scope";
import { getBusiness } from "@/lib/business";

let 乙: typeof mocks.user, 同事 = "";
const 链接 = Object.fromEntries(new URLSearchParams(待补名列表.split("?")[1]));
async function 在请求里<T>(f: () => Promise<T>): Promise<T> {
  mocks.user = { ...乙 };
  mocks.在请求 = true;
  try { return await 以谁的身份(乙.id, f); } finally { mocks.在请求 = false; }
}
async function 页(sp: Record<string, string>) {
  const el = await 在请求里(() => (CustomersPage as (a: never) => Promise<unknown>)({ searchParams: Promise.resolve(sp) } as never));
  return (el as { props: { rows: { name: string }[]; filters: Record<string, string>; total: number } }).props;
}
const 建 = (name: string, salesOwnerId = 乙.id, 余: object = {}) => prisma.customer.create({ data: { name, salesOwnerId, phone: "13900000001", ...余 } });
const 名们 = (rows: { name: string }[]) => rows.map((r) => r.name).sort();
const 该有 = ["名称待补", "名称待补 测试市"];

beforeEach(async () => {
  mocks.看法 = "";
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
  同事 = (await prisma.user.create({ data: { email: "bing", name: "丙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  乙 = { id: u.id, name: "乙", email: "yi", role: "SALES", title: "", avatar: null };
  await setSetting(规则.按组织看客户.key, true);
  忘掉企业版范围();
  for (const n of 该有) await 建(n);
  await 建("编造公司", 乙.id, { remark: "名称待补" });
  const 带项目名 = await 建("编造公司二");
  await prisma.project.create({ data: { name: "名称待补", customerId: 带项目名.id, ownerId: 乙.id, creatorId: 乙.id } });
  await 建("编造公司（名称待补）");
  await 建("名称待补", 同事);
  const 海 = await 建("名称待补");
  await prisma.customerPool.create({ data: { customerId: 海.id } });
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("首页「名称待补」点进客户列表", () => {
  it("首页几位列表就几位：备注、项目名、名字中间带的不算，同事的、公海的不混进来", async () => {
    const p = await 页(链接);
    expect(名们(p.rows)).toEqual(该有);
    expect(p.total).toBe(await 数待补名(乙.id));
    expect(p.filters.namePending).toBe("1");
  });

  it("项目全都已结束的那位，列表和首页的数都不带", async () => {
    const 甲 = await prisma.customer.findFirstOrThrow({ where: { name: "名称待补", salesOwnerId: 乙.id, pool: { is: null } } });
    await prisma.project.create({ data: { name: "编造项目", customerId: 甲.id, ownerId: 乙.id, creatorId: 乙.id, result: "丢单" } });
    忘掉企业版范围();
    const p = await 页(链接);
    expect(名们(p.rows)).toEqual(["名称待补 测试市"]);
    expect(await 数待补名(乙.id)).toBe(1);
  });

  it("两条查询路径都认：带关键词、翻页、看板记忆下仍是这一批；清掉后回到全部", async () => {
    mocks.看法 = "board";
    const p = await 页(链接);
    expect(名们(p.rows)).toEqual(该有);
    const 搜 = await 页({ ...p.filters, keyword: "编造" });
    expect(搜.total).toBe(0);
    expect((await 页({ ...p.filters, keyword: "测试市" })).total).toBe(1);
    expect((await 页({ ...p.filters, pageSize: "10", page: "1" })).filters.namePending).toBe("1");
    mocks.看法 = "";
    expect((await 页({ ...p.filters, namePending: "" })).total).toBe(5);
  });

  it("跨页全选（批量操作用它）和导出只含这一批", async () => {
    const p = await 页(链接);
    const 选 = await 在请求里(() => 取全部客户ids(p.filters as never));
    expect(选.ok && 选.ids.length).toBe(2);
    const 出 = await 在请求里(() => 开始完整导出(p.filters as never));
    expect(出.客户数).toBe(2);
  });

  it("问 AI 时地址里没带范围（或带了认不得的），按页面的默认范围数，和列表一样多", async () => {
    await 建("名称待补 我建的", 同事, { creator: { create: { userId: 乙.id } } });
    忘掉企业版范围();
    for (const 筛 of [{ namePending: "1" }, { namePending: "1", scope: "编造" }] as Record<string, string>[]) {
      const 总 = (await 页(筛)).total;
      const 数 = await 在请求里(async () => {
        const r = await 页面范围条件({ userId: 乙.id, b: await getBusiness(), 页面筛选: 筛 } as never);
        return prisma.customer.count({ where: r!.客户 });
      });
      expect([数, 总]).toEqual([2, 2]);
    }
  });
});
