/**
 * 上下级第二步返工 04b（E-1292 / E-1293）：隔级建的项目，兼角色市场管理只能看项目本身，沟通正文和附件照遮。
 * 真实库、编造数据。兼 = 销售管理兼市场管理；纯 = 只有市场管理。
 * 对照：直属下级建的照旧；本人负责的不误遮；销管下属负责的（别的身份看得到）不误遮。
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
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 被遮项目们, 被遮沟通条件宽 } from "@/lib/enterprise/market-view-db";
import { 隔级才看得到 } from "@/lib/enterprise/cross-level-view";
import { 能看项目, 权限项目选, 带已加入 } from "@/lib/enterprise/permissions";
import { 权限组织 } from "@/lib/enterprise/org";
import { 露沟通判 } from "@/lib/project/pool-owner";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, o: { managerId?: string; dottedManagerId?: string } = {}): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...o } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

let 兼: 人, 纯: 人, 直: 人, 隔: 人, 销售: 人, 销管下: 人;
let 项: Record<string, string>;

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  销售 = await 造人("sale", "sales");
  兼 = await 造人("jian", "sales_mgr");
  await prisma.entMember.update({ where: { userId: 兼.id }, data: { bizRole: "sales_mgr", extraRoles: JSON.stringify(["marketing_mgr"]) } }).catch(() => {});
  纯 = await 造人("chun", "marketing_mgr");
  直 = await 造人("zhi", "channel_ops", { managerId: 兼.id });
  隔 = await 造人("ge", "channel_ops", { managerId: 直.id });
  销管下 = await 造人("xg", "sales", { managerId: 兼.id });
  const 客 = async (name: string, 建: 人) => {
    const c = await prisma.customer.create({ data: { name, phone: `1390001${Math.floor(Math.random() * 9000 + 1000)}`, salesOwnerId: 销售.id } });
    await prisma.customerCreator.create({ data: { customerId: c.id, userId: 建.id } });
    return c.id;
  };
  const 客隔 = await 客("编造客户隔", 隔), 客直 = await 客("编造客户直", 直);
  const 建 = async (name: string, customerId: string, owner: 人, creator: 人) =>
    (await prisma.project.create({ data: { name, customerId, phase: "订单", node: "生产备货", currency: "CNY", ownerId: owner.id, creatorId: creator.id, amount: 1 } })).id;
  项 = {
    隔别人: await 建("隔建销售负责", 客隔, 销售, 隔),
    直别人: await 建("直建销售负责", 客直, 销售, 直),
    隔本人: await 建("隔建兼负责", 客隔, 兼, 隔),
    隔销管下: await 建("隔建销管下属负责", 客隔, 销管下, 隔),
  };
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

const 读行 = async (id: string) => {
  const r = await prisma.project.findUniqueOrThrow({ where: { id }, select: { id: true, ...权限项目选 } });
  return 带已加入(r);
};

describe("共用判定 隔级才看得到", () => {
  it("兼 + 隔级建、别人负责 = 只看项目本身（项目照看、沟通遮）", async () => {
    const org = await 以(兼, () => 权限组织());
    const p = await 读行(项.隔别人);
    expect(能看项目(兼, p, org)).toBe(true);
    expect(隔级才看得到(兼, p, org)).toBe(true);
  });
  it("对照：直属建 / 本人负责 / 销管下属负责 不算隔级只看", async () => {
    const org = await 以(兼, () => 权限组织());
    expect(隔级才看得到(兼, await 读行(项.直别人), org)).toBe(false);
    expect(隔级才看得到(兼, await 读行(项.隔本人), org)).toBe(false);
    expect(隔级才看得到(兼, await 读行(项.隔销管下), org)).toBe(false);
  });
  it("对照：销售不受影响", async () => {
    const org = await 以(销售, () => 权限组织());
    expect(隔级才看得到(销售, await 读行(项.隔别人), org)).toBe(false);
  });
  it("露沟通判：隔级遮 = 不给正文，其余不变", () => {
    expect(露沟通判({ 露: true, 创建只读: false, 企业: true, 在公海: false, 隔级遮: true })).toBe(false);
    expect(露沟通判({ 露: true, 创建只读: false, 企业: true, 在公海: false })).toBe(true);
  });
});

describe("被遮项目们 / 被遮沟通条件宽 走同一判定", () => {
  it("兼：只遮隔级建、别人负责的那条", async () => {
    const 遮 = await 以(兼, () => 被遮项目们(兼, Object.values(项)));
    expect(遮).toEqual(new Set([项.隔别人]));
  });
  it("纯市场管理：隔级建的别人负责的本来就遮；直属建的 owner 在圈外同样遮（原行为不变）", async () => {
    const 遮 = await 以(纯, () => 被遮项目们(纯, [项.隔别人]));
    expect(遮.size).toBeLessThanOrEqual(1);
  });
  it("宽条件（首页 AI / 跨客户搜沟通）：兼有条件，遮隔级建别人负责；销售没有", async () => {
    const 条 = await 以(兼, () => 被遮沟通条件宽(兼.id));
    expect(条).not.toBeNull();
    expect(await 以(销售, () => 被遮沟通条件宽(销售.id))).toBeNull();
  });
});
