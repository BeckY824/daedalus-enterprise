/**
 * T-0527 审后修第二轮（1217h）：真实库、编造数据。
 * 1 沟通：H 类（只因市场下级建过项目才看得到的客户）跟进可见条件、跨客户条件、翻页都只给本人记的
 * 3 回归：市场成员建的客户（市场相关客户）不算 H 类
 * 4 直属下级建的项目上的沟通照常给；隔级才看得到的只给本人记的
 * 2 号码：按客户版脱敏器，H 类一律藏
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 仅市管建项目看得到的 } from "@/lib/enterprise/market-built-scope";
import { 客户沟通汇总, 客户跟进可见条件, 跨客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 号码脱敏器按客户 } from "@/lib/enterprise/phone-mask";
import { loadFollowHistory } from "@/app/(app)/customers/[id]/follow-history-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, o: { managerId?: string } = {}): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(o.managerId ? { managerId: o.managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 时刻 = (分: number) => new Date(1_700_000_000_000 + 分 * 60_000);

let 兼: 人, 纯: 人, 直: 人, 隔: 人, 纯直: 人, 销售: 人;
let 客隔: string, 客直H: string, 客A: string, 项: Record<string, string>;
const 号 = { 隔: "13900021111", 直: "13900022222" };

const 记 = async (customerId: string, ownerId: string, title: string, 分: number, projectId?: string) => {
  const f = await raw.followUp.create({ data: { type: "PHONE", title, content: title, customerId, ownerId, occurredAt: 时刻(分) } });
  if (projectId) await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "lead" } });
};
const 标题们 = async (人: 人, customerId: string, 条件: object | null) =>
  (await raw.followUp.findMany({ where: { customerId, ...(条件 ? { AND: [条件] } : {}) }, select: { title: true } })).map((r) => r.title).sort();

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  销售 = await 造人("sale", "sales");
  兼 = await 造人("jian", "sales_mgr,marketing_mgr");
  纯 = await 造人("chun", "marketing_mgr");
  直 = await 造人("zhi", "channel_ops", { managerId: 兼.id });
  隔 = await 造人("ge", "channel_ops", { managerId: 直.id });
  纯直 = await 造人("chunzhi", "channel_ops", { managerId: 纯.id });
  const 客 = async (name: string, 建: 人, 负责: 人, phone: string) => {
    const c = await prisma.customer.create({ data: { name, phone, salesOwnerId: 负责.id } });
    await prisma.customerCreator.create({ data: { customerId: c.id, userId: 建.id } });
    return c.id;
  };
  客隔 = await 客("编造客户隔", 销售, 销售, 号.隔);
  客直H = await 客("编造客户直H", 销售, 销售, 号.直);
  客A = await 客("编造客户A", 纯直, 销售, "13900023333");
  const 建 = async (name: string, customerId: string, owner: 人, creator: 人) =>
    (await prisma.project.create({ data: { name, customerId, phase: "订单", node: "生产备货", currency: "CNY", ownerId: owner.id, creatorId: creator.id, amount: 1 } })).id;
  项 = { 隔建: await 建("隔建项目", 客隔, 销售, 隔), 直建: await 建("直建项目", 客直H, 销售, 直), PA: await 建("PA项目", 客A, 销售, 纯直) };
  await 记(客隔, 销售.id, "销售老沟通", 1);
  await 记(客隔, 销售.id, "销售隔建沟通", 2, 项.隔建);
  await 记(客隔, 兼.id, "兼本人沟通", 0);
  await 记(客直H, 销售.id, "销售直建沟通", 3, 项.直建);
  await 记(客A, 纯直.id, "纯直PA沟通", 4, 项.PA);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("1 沟通：H 类走所有读口都只给本人记的", () => {
  it("客户跟进可见条件：兼看客隔只剩本人记的", async () => {
    const 条 = await 以(兼, () => 客户跟进可见条件(兼, 客隔));
    expect(await 标题们(兼, 客隔, 条)).toEqual(["兼本人沟通"]);
  });
  it("跨客户跟进可见条件：同上，不挂项目的老沟通也不露", async () => {
    const 条 = await 以(兼, () => 跨客户跟进可见条件(兼));
    expect(await 标题们(兼, 客隔, 条)).toEqual(["兼本人沟通"]);
  });
  it("loadFollowHistory 翻页：同上", async () => {
    const r = await 以(兼, () => loadFollowHistory(客隔));
    expect(JSON.stringify(r)).not.toMatch(/销售老沟通|销售隔建沟通/);
    expect(JSON.stringify(r)).toMatch(/兼本人沟通/);
  });
  it("纯市场管理：隔级建的客户同样只剩本人记的（跨客户条件不放老沟通）", async () => {
    const 隔二 = await raw.customer.create({ data: { name: "编造客户隔二", phone: "13900024444", salesOwnerId: 销售.id } });
    const 纯隔 = await 造人("chunge", "channel_ops", { managerId: 纯直.id });
    const p = await raw.project.create({ data: { name: "纯隔项目", customerId: 隔二.id, phase: "订单", node: "生产备货", currency: "CNY", ownerId: 销售.id, creatorId: 纯隔.id, amount: 1 } });
    await 记(隔二.id, 销售.id, "销售老沟通二", 1);
    await 记(隔二.id, 销售.id, "销售项目沟通二", 2, p.id);
    await 记(隔二.id, 纯.id, "纯本人沟通", 0);
    expect((await 以(纯, () => 仅市管建项目看得到的(raw, [隔二.id]))).size).toBe(1);
    const 条 = await 以(纯, () => 跨客户跟进可见条件(纯));
    expect(await 标题们(纯, 隔二.id, 条)).toEqual(["纯本人沟通"]);
  });
});

describe("3 回归：市场成员建的客户不算 H 类", () => {
  it("纯市管：客A（直属市场成员建、销售负责）不在 H 名单，该成员在 PA 上记的沟通照常看得到", async () => {
    expect((await 以(纯, () => 仅市管建项目看得到的(raw, [客A]))).size).toBe(0);
    const r = await 以(纯, () => 客户沟通汇总({ id: 纯.id }, 客A));
    expect(r.rows.map((x) => x.title)).toContain("纯直PA沟通");
  });
  it("号码：客A 不走藏全部号（兼 / 纯 的角色没设藏，号码原样）", async () => {
    const 脱 = await 以(纯, () => 号码脱敏器按客户([客A]));
    expect(脱(客A)("13900023333")).toBe("13900023333");
  });
});

describe("4 直属 / 隔级", () => {
  it("直属下级建的项目：不在 H 名单，其项目上的沟通照常给", async () => {
    expect((await 以(兼, () => 仅市管建项目看得到的(raw, [客直H]))).size).toBe(0);
    const r = await 以(兼, () => 客户沟通汇总({ id: 兼.id }, 客直H));
    expect(r.rows.map((x) => x.title)).toContain("销售直建沟通");
  });
  it("隔级才看得到的：在 H 名单，销售的沟通不给", async () => {
    expect([...(await 以(兼, () => 仅市管建项目看得到的(raw, [客隔, 客直H])))]).toEqual([客隔]);
    const r = await 以(兼, () => 客户沟通汇总({ id: 兼.id }, 客隔));
    expect(r.rows.map((x) => x.title)).toEqual(["兼本人沟通"]);
  });
  it("号码：直属的按角色电话权限（原样），隔级的一律藏", async () => {
    const 脱 = await 以(兼, () => 号码脱敏器按客户([客隔, 客直H]));
    expect(脱(客直H)(号.直)).toBe(号.直);
    expect(脱(客隔)(号.隔)).not.toBe(号.隔);
    expect(脱(客隔)(号.隔)).toMatch(/\*/);
    expect(脱(null)(号.隔)).toBe(号.隔);
  });
});
