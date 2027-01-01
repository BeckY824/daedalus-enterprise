/**
 * T-1683 参考底价减负：历史项目、标品走到方案敲定不拦不催；历史非标到交付结清才硬拦。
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
import { 存建议价 } from "@/packs/finance/lib/board/price-db";
import { 财务步还差 } from "@/packs/finance/lib/finance-required-db";
import { 看全部 } from "@/lib/team-scope";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 项目id: string;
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

describe("方案敲定", () => {
  it.each([
    ["早于起算日的历史项目", { createdAt: 早 }, ["硬件定制"]],
    ["有导入批次的历史项目", { importBatch: "编造批次" }, ["硬件定制"]],
    ["导入程序建的（只写了导入时间）", { importedAt: T0 }, ["硬件定制"]],
    ["没选产品需求的历史项目", { createdAt: 早 }, []],
    ["新项目、标品", {}, ["常规标品", "硬件标品"]],
  ] as const)("%s：不拦、不进待办、不通知", async (_名, 补, 需) => {
    await 改(补); await 需求(...需);
    expect(await 待办()).toEqual([]);
    expect(await 推走()).toMatchObject({ ok: true });
    await 改({ phase: "商机", node: "成交推进" });
    await 走进();
    expect(await 催()).toBe(0);
  });
  it("新项目、非标（混了一项也算）：照旧拦、进待办、通知一次", async () => {
    await 需求("常规标品", "硬件定制");
    expect(await 待办()).toEqual([项目id]);
    expect(await 推走()).toMatchObject({ ok: false, error: expect.stringContaining("等财务填参考底价") });
    await 改({ node: "成交推进" }); await 走进();
    expect(await 催()).toBe(1);
  });
  it("新项目、没选产品需求：拦，先叫人选；没选之前不进财务待办、不催，选成定制就进", async () => {
    expect(await 待办()).toEqual([]);
    await 改({ node: "成交推进" }); await 走进();
    expect(await 催()).toBe(0);
    const 点通知 = () => 以(财务, async () => (await import("@/packs/finance/lib/board/todo-detail")).读待办详情(财务 as never, "底价", 项目id));
    const 等选 = "等负责人选好需求类型；选的是标品就不用填";
    expect(await 点通知()).toEqual({ ok: false, error: 等选 });
    const { 读建议价 } = await import("@/packs/finance/lib/board/price-db");
    expect(await 以(财务, () => 读建议价(财务 as never, 项目id))).toMatchObject({ 话: 等选, 能填: true });
    await 需求("硬件定制"); expect(await 待办()).toEqual([项目id]);
    expect(await 点通知()).toMatchObject({ ok: true });
    await 改({ productNeeds: null });
    expect(await 推走()).toMatchObject({ ok: false, error: expect.stringContaining("先选需求类型；选的是标品就不用等财务") });
  });
  it("标品改非标、再改回来：待办当场跟着变，已填的价留着", async () => {
    await 需求("内容标品"); expect(await 待办()).toEqual([]);
    await 需求("硬件定制"); expect(await 待办()).toEqual([项目id]);
    await 定价(); await 需求("内容标品");
    expect((await 看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } })))?.suggestedPrice).toBe(100000);
  });
  it("标品选项改了名：新名旧名都认", async () => {
    await prisma.entDictItem.upsert({ where: { id: "dict-projProduct-0" }, update: { name: "编造新名标品" }, create: { id: "dict-projProduct-0", kind: "projProduct", name: "编造新名标品" } as never });
    await 需求("编造新名标品"); expect(await 待办()).toEqual([]);
    await 需求("常规标品"); expect(await 待办()).toEqual([]);
  });
});

describe("点旧的底价通知（T-1712）", () => {
  const 问 = () => 以(财务, async () => {
    const { 读财务待办 } = await import("@/packs/finance/lib/board/board-todo");
    const { 说办不了 } = await import("@/packs/finance/lib/board/todo-target");
    return (await 说办不了(财务 as never, await 读财务待办(财务 as never, T0), `底价:${项目id}`)).话;
  });
  const 原句 = "这一条现在不用办了";
  it.each([
    ["新项目没选需求类型", {}, [], "。等负责人选好需求类型；选的是标品就不用填"],
    ["标品", {}, ["常规标品"], "。标品不用填参考底价"],
    ["老项目标品", { createdAt: 早 }, ["常规标品"], "。标品不用填参考底价"],
    ["老项目没选需求类型、停在方案敲定", { createdAt: 早 }, [], "。老项目，交付结清前由财务补上"],
    ["说不清原因（已往下走的非标）", { node: "成交推进" }, ["硬件定制"], ""],
  ] as const)("%s", async (_名, 补, 需, 后句) => {
    await 改(补); await 需求(...需);
    expect(await 问()).toBe(原句 + 后句);
  });
  it("已填过价又往下走的：照旧说办完", async () => {
    await 需求("硬件定制"); await 定价(); await 改({ node: "成交推进" });
    expect(await 问()).toBe("这一条已经办完");
  });
});

describe("首款到账", () => {
  it("历史项目：没确认也只提醒，不拦", async () => {
    await 改({ createdAt: 早 }); await 停在("订单", "首款到账");
    const p = await 项目();
    const r = await 看全部(() => 财务步还差(prisma as never, 规, p as never, { 往前: true, 点交付结清: false }));
    expect(r).toMatchObject({ 步: "首款到账", 只提醒: true, 老单: true });
  });
});

describe("交付结清", () => {
  beforeEach(() => 停在("订单", "尾款结算"));
  it("历史非标：缺参考底价硬拦；填了就不再差这项", async () => {
    await 改({ createdAt: 早 }); await 需求("硬件定制");
    expect(await 底价项()).toEqual(["参考底价"]);
    expect((await 结清差())!.只提醒).toBe(false);
    await 定价(); expect(await 底价项()).toEqual([]);
  });
  it("历史项目别的财务项缺了也硬拦（设置是只提醒时也一样）；新项目照设置只提醒", async () => {
    await 改({ createdAt: 早 }); await 需求("常规标品");
    const r = (await 结清差())!;
    expect(r.缺.length).toBeGreaterThan(0);
    expect(r.只提醒).toBe(false);
    await 改({ createdAt: T0 });
    expect((await 结清差())!.只提醒).toBe(true);
  });
  it("填了结算底价就算有参考底价，不用写两遍", async () => {
    await 改({ createdAt: 早 }); await 需求("硬件定制");
    expect(await 底价项()).toEqual(["参考底价"]);
    await 看全部(() => prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 90000, basePriceCurrency: "CNY" } as never }));
    expect(await 底价项()).toEqual([]);
  });
  it("历史、没选产品需求：要，话里说可以先选；选成标品就不要了", async () => {
    await 改({ importBatch: "编造批次" });
    expect(await 底价项()).toEqual(["参考底价（没选需求类型的，先选；是标品就不用填）"]);
    await 需求("硬件标品"); expect(await 底价项()).toEqual([]);
  });
  it("新项目：标品、非标结清都不因为参考底价拦", async () => {
    await 需求("常规标品"); expect(await 底价项()).toEqual([]);
    await 需求("硬件定制"); expect(await 底价项()).toEqual([]);
  });
  it("负责人点交付结清：拦下并写明参考底价；财务收到的链接到填价那格", async () => {
    await 改({ createdAt: 早, balanceSettled: true, acceptancePassed: true }); await 需求("硬件定制");
    const r = await 以(销售, () => 改节点(销售, 项目id, { phase: "订单", node: "尾款结算", result: "交付结清" }));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("参考底价") });
    const { 拦的话与提醒 } = await import("@/packs/finance/lib/finance-required-db");
    const { 读组织 } = await import("@/lib/enterprise/org");
    const t = await 看全部(async () => 拦的话与提醒(prisma, await 读组织(), { id: 项目id, name: "编造项目甲" }, "交付结清", ["参考底价"]));
    await t.发提醒();
    const n = await 看全部(() => prisma.entNotice.findMany({ where: { userId: 财务.id, dedupeKey: { startsWith: "fin-req:" } } }));
    expect(n.some((x) => x.link?.includes("project-price"))).toBe(true);
  });
  it("结清因缺参考底价被拦过：进财务待办，点得开；没点过的不列；填了参考底价或结算底价就消失", async () => {
    await 改({ importedAt: T0, balanceSettled: true, acceptancePassed: true }); await 需求("硬件定制");
    expect(await 待办()).toEqual([]);
    const 点 = () => 以(销售, () => 改节点(销售, 项目id, { phase: "订单", node: "尾款结算", result: "交付结清" }));
    expect(await 点()).toMatchObject({ ok: false });
    // 财务名单后来换了人：新来的也看得到（不靠当时发给谁的通知）
    const 新财务 = await 造人("fin2", "测试财务乙", "SALES", "admin");
    开票列表财务.add(新财务.id); await setSetting(可标已开票键, [新财务.id]); 刷(); await 载入能力开关(); 忘掉企业版范围();
    expect(await 以(新财务, async () => (await (await import("@/packs/finance/lib/board/board-todo")).读财务待办(新财务 as never, T0))!.底价.map((r) => r.id))).toEqual([项目id]);
    开票列表财务.delete(新财务.id); await setSetting(可标已开票键, [财务.id]); 刷(); await 载入能力开关(); 忘掉企业版范围();
    expect(await 待办()).toEqual([项目id]);
    const { 读待办详情 } = await import("@/packs/finance/lib/board/todo-detail");
    expect(await 以(财务, () => 读待办详情(财务 as never, "底价" as never, 项目id))).toMatchObject({ ok: true });
    await 需求("常规标品"); expect(await 待办()).toEqual([]);
    await 需求(); expect(await 待办()).toEqual([]);
    await 需求("硬件定制"); expect(await 待办()).toEqual([项目id]);
    await 看全部(() => prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 90000, basePriceCurrency: "CNY" } as never }));
    expect(await 待办()).toEqual([]);
    await 看全部(() => prisma.entCommission.deleteMany({ where: { projectId: 项目id } }));
    await 定价(); expect(await 待办()).toEqual([]);
  });
  it("板块关着：不查底价", async () => {
    await 开(false); await 改({ createdAt: 早 }); await 需求("硬件定制");
    expect(await 底价项()).toEqual([]);
  });
});
