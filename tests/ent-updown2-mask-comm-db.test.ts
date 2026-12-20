/**
 * 上下级第二步返工（审 8 必改 2、3 + 可改 1）：真实库、编造数据。
 * 市场管理 市管：直属 下，下的下级 孙（隔级），虚线下属 虚。
 * 2. 沟通正文 / 历史变更只放直属一级（Even E-753「手下」）：隔级 / 虚线下属建的客户，沟通照旧遮；
 * 3. 遮金额跟上看的范围：隔级 / 虚线下属建、别人负责 = 遮（列表合计和单条各测），下属自己负责 = 不遮；
 * 可改 1：虚线下属建、现归别人的客户，市场管理看得到，也算「虚线客户」（不许在它下面直接建项目）。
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
import { 读项目列表 } from "@/lib/project/list";
import { 金额遮这个项目 } from "@/lib/project/amount-mask";
import { 市场可全看创建人们, 是市场创建全看客户 } from "@/lib/enterprise/market-view-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, o: { managerId?: string; dottedManagerId?: string } = {}): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...o } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

const 额 = { 孙别人: 111111, 虚别人: 222222, 孙自己: 333333, 下别人: 444444 };
let 市管: 人, 下: 人, 孙: 人, 虚: 人, 销售: 人;
let 项: Record<string, string>, 客孙: string, 客虚: string, 客下: string;

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  销售 = await 造人("sale", "sales");
  市管 = await 造人("shiguan", "marketing_mgr");
  下 = await 造人("xia", "channel_ops", { managerId: 市管.id });
  孙 = await 造人("sun", "channel_ops", { managerId: 下.id });
  虚 = await 造人("xu", "channel_ops", { dottedManagerId: 市管.id });
  const 客 = async (name: string, 建: 人) => {
    const c = await prisma.customer.create({ data: { name, phone: `1390000${Math.floor(Math.random() * 9000 + 1000)}`, salesOwnerId: 销售.id } });
    await prisma.customerCreator.create({ data: { customerId: c.id, userId: 建.id } });
    return c.id;
  };
  客孙 = await 客("编造客户孙", 孙); 客虚 = await 客("编造客户虚", 虚); 客下 = await 客("编造客户下", 下);
  const 建 = async (name: string, customerId: string, owner: 人, creator: 人, amount: number) =>
    (await prisma.project.create({ data: { name, customerId, phase: "订单", node: "生产备货", currency: "CNY", ownerId: owner.id, creatorId: creator.id, amount } })).id;
  项 = {
    孙别人: await 建("孙建销售负责", 客孙, 销售, 孙, 额.孙别人),
    虚别人: await 建("虚建销售负责", 客虚, 销售, 虚, 额.虚别人),
    孙自己: await 建("孙建孙负责", 客孙, 孙, 孙, 额.孙自己),
    下别人: await 建("下建销售负责", 客下, 销售, 下, 额.下别人),
  };
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("必改 2：沟通正文 / 历史变更只放直属一级", () => {
  it("可全看创建人们 = 本人 + 直属下级；隔级、虚线下属不在里面", async () => {
    const 们 = await 以(市管, () => 市场可全看创建人们(市管.id));
    expect(们).toEqual(new Set([市管.id, 下.id]));
  });
  it("直属下级建的客户：沟通全看；隔级 / 虚线下属建的：照旧遮", async () => {
    expect(await 以(市管, () => 是市场创建全看客户(市管.id, 客下))).toBe(true);
    expect(await 以(市管, () => 是市场创建全看客户(市管.id, 客孙))).toBe(false);
    expect(await 以(市管, () => 是市场创建全看客户(市管.id, 客虚))).toBe(false);
  });
});

describe("必改 3：遮金额跟上看的范围", () => {
  it("单条：隔级 / 虚线下属建、别人负责 = 遮；下属自己负责 = 不遮；直属下级建别人负责 = 遮", async () => {
    expect(await 以(市管, () => 金额遮这个项目(市管, 项.孙别人))).toBe(true);
    expect(await 以(市管, () => 金额遮这个项目(市管, 项.虚别人))).toBe(true);
    expect(await 以(市管, () => 金额遮这个项目(市管, 项.下别人))).toBe(true);
    expect(await 以(市管, () => 金额遮这个项目(市管, 项.孙自己))).toBe(false);
  });
  it("列表合计：只剩下属自己负责的那一条；被遮的单数照算", async () => {
    const d = await 以(市管, () => 读项目列表(市管, {}, undefined, { 每列: true, 要列表页: false }));
    expect(d.看板合计.reduce((n, g) => n + g.amount, 0)).toBe(额.孙自己);
    expect(d.看板合计.reduce((n, g) => n + g.数, 0)).toBeGreaterThanOrEqual(4);
  }, 120_000);
});

describe("可改 1：虚线下属建、现归别人的客户也是「虚线客户」", () => {
  it("市场管理在它下面直接建项目被拦（和虚线下属负责的那批一致）", async () => {
    await expect(以(市管, () => prisma.project.create({ data: { name: "越权建", customerId: 客虚, phase: "线索", node: "待分配", currency: "CNY", ownerId: 市管.id, creatorId: 市管.id } }))).rejects.toThrow();
  }, 60_000);
});
