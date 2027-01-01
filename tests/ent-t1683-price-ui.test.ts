/**
 * T-1683 参考底价减负的界面数据：价格卡小字、看不到价的人不下发数；补填框的纯判断。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { beijingDay } from "@/lib/business-clock";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 默认组织规则, type 组织规则 } from "@/lib/project-core/org-rules";
import { 改节点 } from "@/lib/project/db";
import { 存建议价, 读建议价 } from "@/packs/finance/lib/board/price-db";
import { 读请财务填 } from "@/packs/finance/lib/board/price-ask";
import { 归类, 要带出需求类型, 算窗口状态, type 窗里环境 } from "@/lib/project/required-fill";
import { 财务步还差 } from "@/packs/finance/lib/finance-required-db";
import { 看全部 } from "@/lib/team-scope";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 上级: 人, 项目id: string;
const T0 = new Date(1_900_000_000_000);
const 早 = new Date(T0.getTime() - 40 * 86_400_000);
const 规: 组织规则 = { ...默认组织规则, 节点推进: { 开: true, 必填: {}, 生效于: null, 范围: "全部" }, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(T0) } } as 组织规则;
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };
const 改 = (data: Record<string, unknown>) => 看全部(() => prisma.project.update({ where: { id: 项目id }, data }));
const 需求 = (...名: string[]) => 改({ productNeeds: 名.length ? JSON.stringify(名) : null });
const 项目 = async () => (await 看全部(() => prisma.project.findUnique({ where: { id: 项目id } })))!;
const 停在 = (phase: string, node: string) => 改({ phase, node });
const 推走 = () => 以(销售, () => 改节点(销售, 项目id, { phase: "商机", node: "成交推进", result: null }));
const 定价 = () => 以(财务, () => 存建议价(财务, 项目id, { price: 100000, currency: "CNY", quotedBy: "编造报价人" }, T0));
const 待办 = () => 以(财务, async () => (await (await import("@/packs/finance/lib/board/board-todo")).读财务待办(财务 as never, T0))!.底价.map((r) => r.id));
const 催 = () => 看全部(() => prisma.entNotice.count({ where: { dedupeKey: { startsWith: "price-need:" } } }));
const 走进 = async () => {
  const { 改项目节点 } = await import("@/lib/project/node-write");
  await 看全部(() => prisma.$transaction((tx) => 改项目节点(tx, { projectId: 项目id, 从: { phase: "商机", node: "成交推进", result: null }, 到: { phase: "商机", node: "方案敲定", result: null }, 操作人: 销售, 另写: {}, 留痕: { userId: 销售.id } })));
};
const 结清差 = async () => { const p = await 项目(); return 看全部(() => 财务步还差(prisma as never, 规, p as never, { 往前: false, 点交付结清: true })); };
const 底价项 = async () => (await 结清差())?.缺.filter((x) => x.includes("参考底价")) ?? [];

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  上级 = await 造人("up", "测试上级", "MANAGER", "sales_mgr");
  await prisma.entMember.update({ where: { userId: 销售.id }, data: { managerId: 上级.id } });
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting("orgRules", 规);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900001234", salesOwnerId: 销售.id } });
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "方案敲定", amount: 120000, currency: "CNY", createdAt: T0 } })).id;
  刷(); 忘掉企业版范围(); mocks.user = { ...管 };
  await 开(true);
});
afterEach(async () => { 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 看 = (u: 人) => 以(u, () => 读建议价(u, 项目id));
const 老话 = "老项目，交付结清前由财务补上";
const 标话 = "标品不用填参考底价";

describe("价格卡小字", () => {
  it("历史项目非标、没填价：写老项目那句；已有结局不写", async () => {
    await 改({ createdAt: 早 }); await 需求("硬件定制");
    expect((await 看(销售))?.话).toBe(老话);
    await 改({ result: "成交" });
    expect((await 看(销售))?.话).toBeUndefined();
  });
  it("标品没填价：写标品那句，且不给「请财务填」", async () => {
    await 需求("常规标品");
    expect((await 看(销售))?.话).toBe(标话);
    expect(await 以(销售, () => 读请财务填(销售, 项目id, T0))).toBeNull();
  });
  it("新项目非标：没有小字，「请财务填」照旧", async () => {
    await 需求("硬件定制");
    expect((await 看(销售))?.话).toBeUndefined();
    expect(await 以(销售, () => 读请财务填(销售, 项目id, T0))).toBe("可请");
  });
  it("填了价就没有小字", async () => {
    await 需求("常规标品"); await 定价();
    expect((await 看(销售))?.话).toBeUndefined();
  });
  it.each([["标品", "常规标品", 标话], ["历史非标", "硬件定制", 老话]])("看不到价的人（%s）：只有话，不带任何数", async (_名, 类, 话) => {
    if (类 === "硬件定制") await 改({ createdAt: 早 });
    await 需求(类);
    expect(await 看(上级)).toEqual({ 能看: false, 已附同意: false, 话 });
    await 定价();
    const 有价后 = await 看(上级);
    expect(有价后).toEqual({ 能看: false, 已附同意: false });
    expect(JSON.stringify(有价后)).not.toContain("100000");
  });
  it("财务板块关着：整个没有", async () => {
    await 需求("常规标品"); await 开(false);
    expect(await 看(销售)).toBeNull();
  });
});

describe("补填框判断", () => {
  const 环 = (x: Partial<窗里环境> = {}): 窗里环境 => ({ 能就地改: true, 改不了话: "只能看", 有画像: true, 没选需求: true, 联系人数: 1, ...x } as 窗里环境);
  const 画像 = (productNeeds: string[]) => ({ 画像: { 项们: [], 值: { productNeeds } } }) as never;
  it("没选产品需求、本人能改：把需求类型带出来；那行写先选产品需求", () => {
    expect(要带出需求类型(["建议成交价"], 环(), 画像([]))).toBe(true);
    expect(归类("建议成交价", 环())).toMatchObject({ 类: "去", 原因: "先选需求类型；选的是标品就不用等财务" });
  });
  it("已选了、不能改、不差底价：不带", () => {
    expect(要带出需求类型(["建议成交价"], 环({ 没选需求: false }), 画像(["硬件定制"]))).toBe(false);
    expect(要带出需求类型(["建议成交价"], 环({ 能就地改: false }), 画像([]))).toBe(false);
    expect(要带出需求类型(["合同金额"], 环(), 画像([]))).toBe(false);
    expect(归类("建议成交价", 环({ 没选需求: false }))).toMatchObject({ 原因: "等财务填参考底价" });
  });
  it("正在存需求类型时底价那行不挡按钮；没填它就挡", () => {
    const 行 = ["需求类型", "建议成交价"];
    expect(算窗口状态(行, 环(), () => ["常规标品"], [], true).能一键完成).toBe(true);
    expect(算窗口状态(行, 环(), () => [], [], true).能一键完成).toBe(false);
  });
});
