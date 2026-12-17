/**
 * T-0527 第四轮（1217h）：真实库、编造数据。
 * S1 只因市场下级建过项目才看得到的客户：客户关键词、客户号码条件（项目列表手机号筛选、全局搜索客户组同一个）、联系人号码条件，只认整号，号码片段搜不中
 * S2 市场管理本人建的项目不算隔级（P-看-04 本人 + 直属）
 * S4 总管理、系统管理员、纯销售管理看自己链内客户的号码与沟通，与改动前一致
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
import { 客户沟通汇总 } from "@/lib/enterprise/customer-follow-feed";
import { 号码脱敏器按客户全集 } from "@/lib/enterprise/phone-mask";
import { 客户关键词条件, 客户号码条件, 联系人号码微信条件 } from "@/lib/search-keyword";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, o: { managerId?: string; 账号角色?: string } = {}): Promise<人> => {
  const email = `${key}@x`;
  const role = o.账号角色 ?? "SALES";
  const u = await prisma.user.create({ data: { email, name: key, title: "", role, password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(o.managerId ? { managerId: o.managerId } : {}) } });
  return { id: u.id, name: key, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 时刻 = (分: number) => new Date(1_700_000_000_000 + 分 * 60_000);

let 兼: 人, 直: 人, 隔: 人, 销售: 人;
let 客隔: string, 客直: string, 客本: string;
const 号 = { 隔: "13900041111", 直: "13900042222", 本: "13900043333" };
const 找客户 = async (条件: object | null) => (条件 ? (await prisma.customer.findMany({ where: 条件 as never, select: { id: true } })).map((c) => c.id) : []);

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  销售 = await 造人("sale4", "sales");
  兼 = await 造人("jian4", "sales_mgr,marketing_mgr");
  直 = await 造人("zhi4", "channel_ops", { managerId: 兼.id });
  隔 = await 造人("ge4", "channel_ops", { managerId: 直.id });
  const 客 = async (name: string, phone: string, owner: 人) => {
    const c = await prisma.customer.create({ data: { name, phone, salesOwnerId: owner.id } });
    await prisma.customerCreator.create({ data: { customerId: c.id, userId: owner.id } });
    await prisma.contact.create({ data: { name: `${name}联系人`, phone, customerId: c.id, isPrimary: true } });
    return c.id;
  };
  客隔 = await 客("编造四客隔", 号.隔, 销售);
  客直 = await 客("编造四客直", 号.直, 销售);
  客本 = await 客("编造四客本", 号.本, 销售);
  const 建 = async (name: string, customerId: string, creator: 人) =>
    (await prisma.project.create({ data: { name, customerId, phase: "订单", node: "生产备货", currency: "CNY", ownerId: 销售.id, creatorId: creator.id, amount: 1 } })).id;
  await 建("四隔建项目", 客隔, 隔);
  await 建("四直建项目", 客直, 直);
  await 建("四本隔建项目", 客本, 隔);
  await 建("四本兼建项目", 客本, 兼);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("S1 只因市场下级建过项目才看得到的客户：搜索只认整号", () => {
  it("客户关键词：号码片段搜不中隔级客户，整号搜得中；直属建的片段照旧搜得中", async () => {
    const 片 = await 以(兼, async () => 找客户(await 客户关键词条件("1390004111", true, 兼.id)));
    expect(片).not.toContain(客隔);
    const 整 = await 以(兼, async () => 找客户(await 客户关键词条件(号.隔, true, 兼.id)));
    expect(整).toContain(客隔);
    const 直片 = await 以(兼, async () => 找客户(await 客户关键词条件("1390004222", true, 兼.id)));
    expect(直片).toContain(客直);
  });
  it("客户号码条件（项目列表手机号筛选、全局搜索同走这个）：片段搜不中，整号搜得中，直属建的片段照旧", async () => {
    expect(await 以(兼, async () => 找客户(await 客户号码条件("1390004111", 兼.id)))).not.toContain(客隔);
    expect(await 以(兼, async () => 找客户(await 客户号码条件("4111", 兼.id)))).not.toContain(客隔); // 4 位短片段
    expect(await 以(兼, async () => 找客户(await 客户号码条件(号.隔, 兼.id)))).toContain(客隔);
    expect(await 以(兼, async () => 找客户(await 客户号码条件("1390004222", 兼.id)))).toContain(客直);
  });
  it("联系人号码条件（全局搜索联系人组）：片段不中隔级客户的联系人，整号中", async () => {
    const 取 = (w: string) => 以(兼, async () => (await prisma.contact.findMany({ where: { OR: await 联系人号码微信条件(w, true) }, select: { customerId: true } })).map((c) => c.customerId));
    expect(await 取("1390004111")).not.toContain(客隔);
    expect(await 取(号.隔)).toContain(客隔);
  });
  it("销售本人（客户负责人）：同一片段照旧搜得到自己的客户", async () => {
    expect(await 以(销售, async () => 找客户(await 客户号码条件("1390004111", 销售.id)))).toContain(客隔);
  });
});

describe("S2 市场管理本人建的项目不算隔级", () => {
  it("客户上既有隔级建的、也有兼本人建的项目：号码按角色权限，不藏", async () => {
    const 按 = await 以(兼, () => 号码脱敏器按客户全集(兼.id));
    expect(按(客本)(号.本)).toBe(号.本);
    expect(按(客隔)(号.隔)).toMatch(/\*/);
  });
});

describe("S4 对照：总管理、系统管理员、纯销售管理看自己链内客户，与改动前一致", () => {
  const 链内 = async (viewer: 人, key: string) => {
    const 员工 = await 造人(`emp-${key}`, "sales", { managerId: viewer.id });
    const c = await prisma.customer.create({ data: { name: `编造四链内${key}`, phone: `1390005${key}`, salesOwnerId: 员工.id } });
    await prisma.contact.create({ data: { name: `链内联系人${key}`, phone: `1390005${key}`, customerId: c.id, isPrimary: true } });
    const p = await prisma.project.create({ data: { name: `四链内项目${key}`, customerId: c.id, phase: "订单", node: "生产备货", currency: "CNY", ownerId: 员工.id, creatorId: 员工.id, amount: 1 } });
    const f = await raw.followUp.create({ data: { type: "PHONE", title: `四链内沟通${key}`, content: "x", customerId: c.id, ownerId: 员工.id, occurredAt: 时刻(1) } });
    await raw.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: "lead" } });
    return { id: c.id, 号: `1390005${key}`, 题: `四链内沟通${key}` };
  };
  const 例 = async (名: string, 造: () => Promise<人>, key: string) => {
    const v = await 造();
    const c = await 链内(v, key);
    忘掉企业版范围();
    const 按 = await 以(v, () => 号码脱敏器按客户全集(v.id));
    const 号码 = 按(c.id)(c.号);
    const r = await 以(v, () => 客户沟通汇总({ id: v.id }, c.id));
    return { 名, 号码, 原号: c.号, 题们: r.rows.map((x) => x.title), 题: c.题 };
  };
  it("总管理 / 系统管理员 / 纯销售管理：号码按各自角色电话权限（不被藏成隔级），沟通照给", async () => {
    const 们 = [
      await 例("总管理", () => 造人("dir4", "director"), "1001"),
      await 例("系统管理员", () => 造人("sys4", "director", { 账号角色: "ADMIN" }), "1002"),
      await 例("纯销售管理", () => 造人("mgr4", "sales_mgr"), "1003"),
    ];
    for (const x of 们) {
      expect(x.号码, `${x.名}号码`).toBe(x.原号);
      expect(x.题们, `${x.名}沟通`).toContain(x.题);
    }
  });
});
