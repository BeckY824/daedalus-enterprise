/** 转一位客户后回话带「还看得到」（T-1757）：客户页据此决定留在原页还是回原列表 */
import { afterAll, beforeEach, expect, it, vi } from "vitest";

const 当前 = vi.hoisted(() => ({ 我: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, projectMode: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: 当前.projectMode }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { 读受限客户详情 } from "@/app/(app)/customers/[id]/restricted";

const 造人 = async (id: string, bizRole: string, 额外: Record<string, unknown> = {}) => {
  await prisma.user.create({ data: { id, email: `${id}@x`, name: id, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: id, bizRole, line: "内贸", ...额外 } });
};
const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => { 当前.我 = { ...当前.我, id, name: id }; return 以谁的身份(id, fn); };

beforeEach(async () => {
  当前.projectMode = false;
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  await 造人("sv-mgr", "sales_mgr");
  await 造人("sv-a", "sales", { managerId: "sv-mgr" });
  await 造人("sv-b", "sales", { managerId: "sv-mgr" });
  await 造人("sv-out", "sales");
  await prisma.customer.create({ data: { id: "sv-c", name: "测试客户甲", phone: "", salesOwnerId: "sv-a", bizLine: "内贸" } });
});
afterAll(() => vi.unstubAllEnvs());

const 转 = (to: string) => 以("sv-mgr", () => assignSalesOwner(["sv-c"], to, null, undefined, { 说明: "客户要求换人跟进对接" }));

it("主管转给另一位下属：还看得到", async () => {
  expect(await 转("sv-b")).toMatchObject({ ok: true, updated: 1, 还看得到: true });
});
it("主管转出自己团队：看不到；撤销后又看得到", async () => {
  const res = await 转("sv-out");
  expect(res).toMatchObject({ ok: true, updated: 1, 还看得到: false });
  if (!res.ok) return;
  expect(await 以("sv-mgr", () => prisma.customer.count({ where: { id: "sv-c" } }))).toBe(0);
  expect(await 以("sv-mgr", () => 撤销改负责人(res.原值 ?? [], "sv-out", res.带过来))).toMatchObject({ ok: true, updated: 1 });
  expect(await 以("sv-mgr", () => prisma.customer.count({ where: { id: "sv-c" } }))).toBe(1);
});
it("销售转自己的客户 = 申请移交，负责人没换：不带「看不到」，留在原页", async () => {
  const res = await 以("sv-a", () => assignSalesOwner(["sv-c"], "sv-b", null));
  expect(res, JSON.stringify(res)).toMatchObject({ ok: true });
  expect(res).not.toHaveProperty("还看得到", false);
});

// 项目模式：客户看不到了，名下还有自己负责的项目，页面给受限详情
const 主管留一个项目后转出 = async (额外: { pooledAt?: Date } = {}) => {
  当前.projectMode = true;
  await prisma.project.create({ data: { name: "测试项目甲", customerId: "sv-c", ownerId: "sv-mgr", creatorId: "sv-mgr", ...额外 } });
  忘掉企业版范围();
  const res = await 转("sv-out");
  expect(await 以("sv-mgr", () => prisma.customer.count({ where: { id: "sv-c" } }))).toBe(0);
  const 详情 = await 以("sv-mgr", () => 读受限客户详情(当前.我, "sv-c", null));
  return { res, 详情 };
};
it("项目模式：客户转出团队、名下还有没进公海的项目：还看得到，受限详情打得开", async () => {
  const { res, 详情 } = await 主管留一个项目后转出();
  expect(res).toMatchObject({ ok: true, updated: 1, 还看得到: true });
  expect(详情).not.toBeNull();
});
it("项目模式：名下那个项目在公海：看不到，受限详情也不给", async () => {
  const { res, 详情 } = await 主管留一个项目后转出({ pooledAt: new Date(0) });
  expect(res).toMatchObject({ ok: true, updated: 1, 还看得到: false });
  expect(详情).toBeNull();
});
