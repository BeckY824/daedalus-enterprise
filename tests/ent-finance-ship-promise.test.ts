/**
 * 款没到同意先发（T-1056）：到了说好付款那天还没收齐，提醒「谁追」和财务，之后每周一次；通知不写金额。
 * 数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "测试s1", email: "s1@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读发货卡 } from "@/lib/project/finance-board/shipment-card";
import { 可标已开票键, 读组织 } from "@/lib/enterprise/org";
import { 还能追的 } from "@/lib/project/finance-board/visible";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 财务提醒扫一遍 } from "@/lib/project/finance-board/due-remind";
import { 撤回发货 } from "@/lib/project/finance-board/shipment-db";

const T0 = 1_900_000_000_000, 时 = 3_600_000, 天 = 24 * 时;
/** T0 + n 天的北京 10:46（T0 本身是周一凌晨） */
const 第 = (n: number) => new Date(T0 + n * 天 + 9 * 时);
const 零点 = (n: number) => new Date(`${北京日(第(n))}T00:00:00+08:00`);
let 管: string, 上级: string, 销售: string, 财务: string, 客户id: string, 项目id: string;

const 造人 = async (key: string, role: string, bizRole: string, managerId?: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return u.id;
};
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
const 建项目 = async (name: string) => (await prisma.project.create({ data: { name, customerId: 客户id, ownerId: 销售, creatorId: 销售, phase: "订单", node: "签订合同", contractAmount: 1000, contractCurrency: "CNY" } })).id;
const 建段 = (projectId: string, amount: number) => prisma.entPaymentStage.create({ data: { projectId, sort: 1, name: "发货款", amount, currency: "CNY", beforeShip: true } });
const 到账 = (projectId: string, amount: number) => prisma.entProjectPayment.create({ data: { projectId, paidAt: 第(0), currency: "CNY", amount, userId: 销售, confirmedAt: 第(0), confirmedById: 财务 } });
const 记号 = (userId: string) => prisma.entNotice.findMany({ where: { userId, dedupeKey: { startsWith: "dueitem:fin:" } }, orderBy: [{ createdAt: "asc" }, { dedupeKey: "asc" }] });
const 催 = (userId: string) => prisma.entNotice.findMany({ where: { userId, dedupeKey: { startsWith: "dueitem:fin:promise:" } }, orderBy: [{ createdAt: "asc" }, { dedupeKey: "asc" }] });

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 上级 = await 造人("boss", "SALES", "sales");
  销售 = await 造人("s1", "SALES", "sales", 上级); 财务 = await 造人("fin", "SALES", "admin");
  开票列表财务.add(财务);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售 } })).id;
  项目id = await 建项目("编造订单一");
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { 开票列表财务.delete(财务); vi.unstubAllEnvs(); vi.restoreAllMocks(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

let 追: string, 单id: string;
/** 一张「先发」放行过的发货单，说好第 n 天付 */
const 先发单 = async (projectId: string, n: number, data: Record<string, unknown> = {}) => (await prisma.entShipment.create({ data: {
  projectId, status: "已放行", content: "编造货一批", method: "自提", requestedById: 销售, requestedAt: 第(0), verdict: "先发", verdictById: 财务, verdictAt: 第(0),
  owedAmount: 876, owedCurrency: "CNY", promisedPayAt: 零点(n), chasedById: 追, ...data,
} })).id;
const 扫 = async (...日: number[]) => { for (const n of 日) await 财务提醒扫一遍(第(n)); };
const 数 = async (...人: string[]) => Promise.all(人.map(async (u) => (await 催(u)).length));

beforeEach(async () => {
  追 = 上级;
  await 建段(项目id, 1000);
  单id = await 先发单(项目id, 10);
});

describe("到说好的那天还没收齐", () => {
  it("当天提醒谁追和财务各一次，之后每周一次；前一天、同一周重扫都不发；不写金额，点开到发货卡", async () => {
    await 扫(9);
    expect(await 数(追, 财务)).toEqual([0, 0]);
    await 扫(10, 10, 13, 16, 17, 18, 24);
    expect((await 催(追)).map((r) => r.title)).toEqual(["说好付款的日子到了：编造订单一", "说好付款日已过 7 天：编造订单一", "说好付款日已过 14 天：编造订单一"]);
    expect(await 数(财务, 销售, 管)).toEqual([3, 0, 0]);
    const r = (await 催(追))[0];
    expect(r.title + r.body).not.toMatch(/876|1,?000|CNY/);
    expect(r.body).not.toContain("请看一下");
    expect(r.link).toBe(`/projects/${项目id}?card=project-shipment#project-shipment`);
  });
  it("谁追就是财务本人只发一条", async () => {
    await prisma.entShipment.update({ where: { id: 单id }, data: { chasedById: 财务 } });
    await 扫(10);
    expect(await 数(财务)).toEqual([1]);
  });
});

describe("旧提醒不再发", () => {
  it("钱收齐了停", async () => {
    await 扫(10);
    await 到账(项目id, 1000);
    await 扫(17);
    expect(await 数(追, 财务)).toEqual([1, 1]);
  });
  it("放行撤回停", async () => {
    await 扫(10);
    mocks.user = { ...mocks.user, id: 销售 };
    expect(await 撤回发货({ id: 销售, role: "SALES", name: "测试s1" }, 单id, "编造原因", 第(11))).toMatchObject({ ok: true });
    await 扫(17);
    expect(await 数(追, 财务)).toEqual([1, 1]);
  });
  it.each([
    ["发货单取消", () => prisma.entShipment.update({ where: { id: 单id }, data: { status: "已取消" } })],
    ["丢单", () => prisma.project.update({ where: { id: 项目id }, data: { result: "丢单" } })],
    ["订单取消待核", () => prisma.entProjectFinance.create({ data: { projectId: 项目id, cancelStatus: "待核" } })],
    ["项目删了", () => prisma.project.update({ where: { id: 项目id }, data: { deletedAt: 第(11) } })],
  ])("%s 停", async (_名, 做) => {
    await 做();
    await 扫(10);
    expect(await 数(追, 财务)).toEqual([0, 0]);
  });
  it("货签收了钱没到，照样提醒", async () => {
    await prisma.entShipment.update({ where: { id: 单id }, data: { status: "已签收" } });
    await 扫(10);
    expect(await 数(追, 财务)).toEqual([1, 1]);
  });
  it("改了日期按新日期算；后面又有一张先发单，认后面那张", async () => {
    await 扫(10);
    await prisma.entShipment.update({ where: { id: 单id }, data: { promisedPayAt: 零点(20) } });
    await 扫(17);
    expect(await 数(追)).toEqual([1]);
    await 扫(20);
    expect(await 数(追)).toEqual([2]);
    await prisma.entShipment.update({ where: { id: 单id }, data: { status: "已签收" } });
    await 先发单(项目id, 40, { seq: 2 });
    await 扫(27, 34);
    expect(await 数(追)).toEqual([2]);
    await 扫(40);
    expect(await 数(追)).toEqual([3]);
  });
});

describe("款齐算不准", () => {
  it("没有付款阶段判不了：照样提醒，写请看一下", async () => {
    await prisma.entPaymentStage.deleteMany({ where: { projectId: 项目id } });
    await 扫(10);
    expect((await 催(追))[0].body).toContain("请看一下");
    expect(await 数(财务)).toEqual([1]);
  });
});

describe("发给谁", () => {
  it("打不开这个项目的人不通知", async () => {
    追 = await 造人("out", "SALES", "sales");
    await prisma.entShipment.update({ where: { id: 单id }, data: { chasedById: 追 } });
    忘掉企业版范围();
    await 扫(10);
    expect(await 数(追, 财务)).toEqual([0, 1]);
  });
  it("项目换了负责人、原来那位打不开了：提醒现任，发货卡上也写现任；没换时照旧（T-1616）", async () => {
    await prisma.entShipment.update({ where: { id: 单id }, data: { chasedById: 销售 } });
    忘掉企业版范围();
    await 扫(10);
    const 新 = await 造人("s9", "SALES", "sales");
    const 卡上 = async () => { 忘掉企业版范围(); return (await 以谁的身份(财务, () => 读发货卡({ id: 财务, name: "测试fin", email: "fin@x", role: "SALES", title: "", avatar: null } as never, 项目id)))!.单们.find((x) => x.id === 单id)!.追款人; };
    expect(await 卡上()).toBe("测试s1");
    expect(await 数(销售, 新, 财务)).toEqual([1, 0, 1]);
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 新, creatorId: 新 } });
    await prisma.customer.update({ where: { id: 客户id }, data: { salesOwnerId: 新 } });
    忘掉企业版范围();
    await 扫(17);
    expect(await 数(销售, 新, 财务)).toEqual([1, 1, 2]);
    const org = (await 读组织())!;
    expect([...(await 还能追的(org, [{ id: "a", projectId: 项目id, chasedById: 销售 }, { id: "b", projectId: 项目id, chasedById: 新 }]))]).toEqual(["b"]);
    expect(await 卡上()).toBe("测试s9");
    await prisma.user.update({ where: { id: 新 }, data: { active: false } });
    expect(await 卡上()).toBe("负责人的上级和系统管理员");
  });
  it("谁追离职了：改通知项目负责人", async () => {
    await prisma.user.update({ where: { id: 追 }, data: { active: false } });
    忘掉企业版范围();
    await 扫(10);
    expect(await 数(追, 销售, 财务)).toEqual([0, 1, 1]);
  });
});

describe("开关", () => {
  it("财务板块关着一条都不发", async () => {
    await 开(false);
    await 扫(10, 17);
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "dueitem:fin:" } } })).toBe(0);
  });
});
