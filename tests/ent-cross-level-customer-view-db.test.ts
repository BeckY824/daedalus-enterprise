/**
 * 1217 追加 6（P-看-04 项目页、客户页、搜索同一口径；E-1293 选 A）：市场管理看隔级下级建的项目，它的客户在客户页也要进得去，只读：
 * 能看客户基本信息和这个隔级项目；同客户下别人负责的其他项目不露；沟通正文照 隔级才看得到 遮；不能改。真实库、编造数据。
 * 对照：直属下级建的照旧有正文；非市场角色不变。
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
import { 被遮项目们 } from "@/lib/enterprise/market-view-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, o: { managerId?: string } = {}): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...o } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

let 兼: 人, 纯: 人, 直: 人, 隔: 人, 直2: 人, 隔2: 人, 销售: 人, 同事: 人;
let 客隔: string, 客直: string, 客隔2: string, 项: Record<string, string>;

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  销售 = await 造人("sale", "sales");
  同事 = await 造人("peer", "sales");
  兼 = await 造人("jian", "sales_mgr,marketing_mgr");
  纯 = await 造人("chun", "marketing_mgr");
  直 = await 造人("zhi", "channel_ops", { managerId: 兼.id });
  隔 = await 造人("ge", "channel_ops", { managerId: 直.id });
  直2 = await 造人("zhi2", "channel_ops", { managerId: 纯.id });
  隔2 = await 造人("ge2", "channel_ops", { managerId: 直2.id });
  // 客户是销售自己建的（不是下级建的）：客户那一路看不到，只靠名下有下级建的项目才该看得到
  const 客 = async (name: string, 建: 人, 负责: 人) => {
    const c = await prisma.customer.create({ data: { name, phone: `1390002${Math.floor(Math.random() * 9000 + 1000)}`, salesOwnerId: 负责.id } });
    await prisma.customerCreator.create({ data: { customerId: c.id, userId: 建.id } });
    return c.id;
  };
  客隔 = await 客("编造客户隔", 销售, 销售);
  客隔2 = await 客("编造客户隔二", 销售, 销售);
  客直 = await 客("编造客户直", 销售, 销售);
  const 建 = async (name: string, customerId: string, owner: 人, creator: 人) =>
    (await prisma.project.create({ data: { name, customerId, phase: "订单", node: "生产备货", currency: "CNY", ownerId: owner.id, creatorId: creator.id, amount: 1 } })).id;
  项 = {
    隔建: await 建("隔建项目", 客隔, 销售, 隔),
    隔客他人: await 建("同客户他人项目", 客隔, 同事, 同事),
    直建: await 建("直建项目", 客直, 销售, 直),
    隔二建: await 建("隔二建项目", 客隔2, 销售, 隔2),
  };
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

const 看客户 = (u: 人, id: string) => 以(u, async () => (await prisma.customer.findUnique({ where: { id }, select: { id: true } }))?.id ?? null);
const 看项目们 = (u: 人, customerId: string) => 以(u, async () => (await prisma.project.findMany({ where: { customerId }, select: { id: true } })).map((p) => p.id).sort());

describe("市场管理看隔级下级建的项目：客户页也进得去（只读）", () => {
  it("兼（销管 + 市场管理）：隔级建项目的客户进得去，直属建的照旧进得去", async () => {
    expect(await 看客户(兼, 客隔)).toBe(客隔);
    expect(await 看客户(兼, 客直)).toBe(客直);
  });
  it("纯市场管理：同上", async () => {
    expect(await 看客户(纯, 客隔2)).toBe(客隔2);
  });
  it("同一客户下别人负责、他本来看不到的项目不露；只露隔级建的那个", async () => {
    expect(await 看项目们(兼, 客隔)).toEqual([项.隔建]);
  });
  it("纯市场管理：同客户下只露隔级建的那个项目，沟通正文遮；列表查询也出这位客户（客户搜索同一口径）", async () => {
    expect(await 看项目们(纯, 客隔2)).toEqual([项.隔二建]);
    expect(await 以(纯, () => 被遮项目们(纯, [项.隔二建]))).toEqual(new Set([项.隔二建]));
    const 列表 = await 以(纯, async () => (await prisma.customer.findMany({ where: { name: { contains: "编造客户隔二" } }, select: { id: true } })).map((c) => c.id));
    expect(列表).toEqual([客隔2]);
  });
  it("只读：不能改客户", async () => {
    await expect(以(兼, () => prisma.customer.update({ where: { id: 客隔 }, data: { major: "x" } }))).rejects.toThrow();
  });
  it("沟通正文：隔级建的遮（兼）；直属建的不遮", async () => {
    expect(await 以(兼, () => 被遮项目们(兼, [项.隔建, 项.直建]))).toEqual(new Set([项.隔建]));
  });
  it("非市场角色不变：别的销售看不到这位客户；同事看不到", async () => {
    expect(await 看客户(同事, 客隔)).toBeNull();
  });
});
