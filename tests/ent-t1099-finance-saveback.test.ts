/**
 * T-1099：电话设成「藏」的负责人拿到的默认抬头、收货人、段名是打了码的，原样交回来时库里必须还是原名；认不出的带星号值不存。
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
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 看全部 } from "@/lib/team-scope";
import { 存开票意向, 提开票申请, 撤回开票申请, 退回开票申请, 读开票卡 } from "@/lib/project/finance-board/invoice-ask-db";

import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 需要发货, 改发货申请 } from "@/lib/project/finance-board/shipment-db";
import { 存付款阶段 } from "@/lib/project/finance-board/stage-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 财务: 人, 项目id: string, 客户id: string;
const T0 = new Date(1_900_000_000_000);

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };
beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY" } })).id;
  刷(); 忘掉企业版范围(); mocks.user = { ...管 };
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 藏电话 = async () => {
  await setSetting(规则.字段权限.key, true);
  await setSetting(字段权限key, { 电话: { sales: "藏" } });
  刷(); await 载入能力开关();
};
const 打过 = async <T,>(d: T) => 以(销售, async () => (await 名字打码器(销售.id)).深(d, 客户id));
const 抬头 = "编造抬头 13912345678 公司", 付款方 = "编造代付 13712345678";

describe("打了码的名字交回来", () => {
  it("开票申请：默认抬头、下拉里的付款方存回原名；认不出的带星号抬头不存", async () => {
    await 开(true);
    await 以(销售, () => 存开票意向(销售, 项目id, "要票", T0));
    const 表单 = (补: Record<string, unknown>) => ({ invoiceKind: "普票", amount: 100, currency: "CNY", ...补 });
    const 提 = (补: Record<string, unknown>) => 以(销售, () => 提开票申请(销售, 项目id, 表单(补), T0));
    const 一 = await 提({ title: 抬头, payerName: 付款方 });
    if (!一.ok) throw new Error(一.error);
    await 以(销售, () => 撤回开票申请(销售, 一.id));
    await 藏电话();
    const 卡 = (await 以(销售, () => 读开票卡(销售, 项目id)))!;
    const 默认 = (await 打过({ 抬头们: 卡.抬头们 })).抬头们[0].name;
    const 付 = (await 打过({ payerName: 卡.付款方们[0] })).payerName;
    expect(默认).toContain("****");
    expect(付).toContain("****");
    const 二 = await 提({ title: 默认, payerName: 付 });
    if (!二.ok) throw new Error(二.error);
    expect(await prisma.entInvoiceRequest.findUnique({ where: { id: 二.id } })).toMatchObject({ title: 抬头, payerName: 付款方 });
    expect((await prisma.entCustomerBilling.findMany({ where: { customerId: 客户id } })).map((x) => x.name).sort()).toEqual([付款方, 抬头].sort());
    await 以(销售, () => 撤回开票申请(销售, 二.id));
    expect(await 提({ title: "认不出 188****0000 公司" })).toMatchObject({ ok: false, error: expect.stringContaining("打了码") });
    expect(await prisma.entInvoiceRequest.count({ where: { title: { contains: "****" } } })).toBe(0);
  });

  it("发货申请：收货人带号码，改申请时原样交回存原名；认不出的不存", async () => {
    await 开(true);
    const 人名 = "编造收货人13612345678";
    const 表单 = (receiverName: string) => ({ method: "自提", content: "编造货一件", receiverName, receiverPhone: "13500000000" });
    const 一 = await 以(销售, () => 需要发货(销售, 项目id, 表单(人名), T0));
    if (!一.ok) throw new Error(一.error);
    await 藏电话();
    const 默认 = (await 打过({ receiverName: 人名 })).receiverName;
    expect(默认).toContain("****");
    expect(await 以(销售, () => 改发货申请(销售, 一.id, 表单(默认), T0))).toEqual({ ok: true });
    expect((await prisma.entShipment.findUnique({ where: { id: 一.id } }))!.receiverName).toBe(人名);
    expect(await 以(销售, () => 改发货申请(销售, 一.id, 表单("认不出188****0000"), T0))).toMatchObject({ ok: false });
    expect((await prisma.entShipment.findUnique({ where: { id: 一.id } }))!.receiverName).toBe(人名);
  });

  it("付款阶段：段名带号码，原样交回存原名；认不出的不存", async () => {
    await 开(true);
    const 段名 = "尾款 找13412345678";
    const 存 = (行: { id?: string; name: string }) => 以(销售, () => 存付款阶段(销售, 项目id, [{ ...行, percent: 100 }], { 现在: T0 }));
    expect(await 存({ name: 段名 })).toEqual({ ok: true });
    const 段 = (await prisma.entPaymentStage.findFirst({ where: { projectId: 项目id } }))!;
    await 藏电话();
    const 默认 = (await 打过({ name: 段.name })).name;
    expect(默认).toContain("****");
    expect(await 存({ id: 段.id, name: 默认 })).toEqual({ ok: true });
    expect((await prisma.entPaymentStage.findUnique({ where: { id: 段.id } }))!.name).toBe(段名);
    expect(await 存({ id: 段.id, name: "认不出 188****0000" })).toMatchObject({ ok: false });
    expect((await prisma.entPaymentStage.findUnique({ where: { id: 段.id } }))!.name).toBe(段名);
  });
});
