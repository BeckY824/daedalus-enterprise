/**
 * 客户列表认 ?ownerId= 作 ?salesOwnerId= 的别名（12-07）：只给 ownerId 时按该人过滤；两个都给时 salesOwnerId 优先；
 * 该人不在当前用户可见范围时不多露（沿用 salesOwnerId 原路径的组织范围校验）。
 * 打开页面的量法同 tests/ent-cust-list-country-idle.test.ts
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
  在请求: false,
}));
vi.mock("next/headers", async (原) => ({
  ...(await 原<object>()),
  cookies: async () => {
    if (!mocks.在请求) throw new Error("不在请求里");
    return { get: () => undefined };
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
vi.mock("@/app/(app)/projects/ProjectsView", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import CustomersPage from "@/app/(app)/customers/page";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: null } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
type 视图参数 = { rows: { id: string; name: string }[]; total: number; filters: Record<string, string> };

async function 打开(sp: Record<string, string>, 谁: 人): Promise<视图参数> {
  mocks.user = { ...谁 };
  mocks.在请求 = true;
  try {
    const el = await 以谁的身份(谁.id, () => (CustomersPage as (a: never) => Promise<unknown>)({ searchParams: Promise.resolve(sp) } as never));
    return (el as { props: 视图参数 }).props;
  } finally { mocks.在请求 = false; }
}
const 名们 = (p: 视图参数) => p.rows.map((r) => r.name).sort();

let 总管: 人, 甲: 人, 乙: 人;
let 号 = 0;
const 客户 = (name: string, salesOwnerId: string) =>
  prisma.customer.create({ data: { name, salesOwnerId, phone: `1370000${String(++号).padStart(4, "0")}` } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("enterprise.rule.org_scope", true);
  总管 = await 造人("boss", "admin");
  甲 = await 造人("jia", "sales");
  乙 = await 造人("yi", "sales");
  忘掉企业版范围();
  await 客户("甲的客户", 甲.id);
  await 客户("乙的客户", 乙.id);
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("?ownerId= 是 ?salesOwnerId= 的别名", () => {
  it("只给 ownerId：按该人过滤，筛选框显示该人", async () => {
    const p = await 打开({ ownerId: 乙.id }, 总管);
    expect(名们(p)).toEqual(["乙的客户"]);
    expect(p.filters.salesOwnerId).toBe(乙.id);
  });
  it("两个都给：salesOwnerId 优先", async () => {
    const p = await 打开({ ownerId: 乙.id, salesOwnerId: 甲.id }, 总管);
    expect(名们(p)).toEqual(["甲的客户"]);
    expect(p.filters.salesOwnerId).toBe(甲.id);
  });
  it("salesOwnerId 给空串、ownerId 有值：认 ownerId", async () => {
    const p = await 打开({ ownerId: 乙.id, salesOwnerId: "" }, 总管);
    expect(名们(p)).toEqual(["乙的客户"]);
  });
  it("权限照旧：销售带别人的 ownerId 看不到别人的客户，和 salesOwnerId 同结果", async () => {
    const 别名 = await 打开({ ownerId: 乙.id }, 甲);
    const 原 = await 打开({ salesOwnerId: 乙.id }, 甲);
    expect(名们(别名)).toEqual(名们(原));
    expect(名们(别名)).not.toContain("乙的客户");
  });
  it("带关键词（走快速分页）：ownerId 同样当 salesOwnerId 用", async () => {
    const p = await 打开({ ownerId: 乙.id, keyword: "客户" }, 总管);
    expect(名们(p)).toEqual(["乙的客户"]);
    expect(p.total).toBe(1);
    expect(p.filters.salesOwnerId).toBe(乙.id);
  });
  it("市场角色打开 /customers 带 ownerId：交给项目页原样当项目负责人，不被别名吃掉", async () => {
    const 市管 = await 造人("mkt", "marketing_mgr");
    忘掉企业版范围();
    const p = await 打开({ ownerId: 乙.id, view: "out" }, 市管);
    expect(p.filters.ownerId).toBe(乙.id);
    expect(p.filters.salesOwnerId).toBeUndefined();
  });
  it("市场角色「换回客户列表」去掉项目负责人 ownerId（项目负责人不当销售负责人用）", () => {
    const 源 = readFileSync("src/app/(app)/projects/ProjectsView.tsx", "utf8");
    expect(源).toMatch(/换市场视图\("list", router, \["ownerId"\]\)/);
  });
});
