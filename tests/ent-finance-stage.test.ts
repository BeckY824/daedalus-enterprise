/**
 * 付款阶段（T-1056 第二趟）：存、合计等于应收、调平、到账冲抵、事件算应收日、款齐、开关关着照旧。
 * 测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认回款, 撤销回款确认 } from "@/lib/project/proof-db";
import { 存付款阶段, 改冲抵, 付款情况, 记阶段事件, 调平付款阶段, 重冲付款阶段, 算应收日, 阶段话, type 阶段输入 } from "@/lib/project/finance-board/stage-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 别人: 人, 项目id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean | undefined) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 别人 = await 造人("s2", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", contractAmount: 1000, contractCurrency: "CNY" } })).id;
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 三段: 阶段输入[] = [
  { name: "预付", percent: 30, triggerEvent: "签约", beforeShip: true },
  { name: "发货款", percent: 60, triggerEvent: "发货", days: 3, dayKind: "自然日", beforeShip: true },
  { name: "质保金", percent: 10, triggerEvent: "验收", days: 365, dayKind: "自然日", retention: true },
];
const 存 = (行: 阶段输入[], u: 人 = 销售, 原因?: string) => 以(u, () => 存付款阶段(u, 项目id, 行, { 原因, 现在: new Date(T0) }));
const 段们 = () => prisma.entPaymentStage.findMany({ where: { projectId: 项目id, voidedAt: null }, orderBy: { sort: "asc" } });
const 金额 = async () => (await 段们()).map((s) => s.amount);
const 到账 = async (amount: number, i = 0) => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0 + i * 天), currency: "CNY", amount, userId: 销售.id } })).id;
const 确认 = async (id: string) => expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true });
const 冲 = async () => {
  const [们, 行] = [await 段们(), await prisma.entPaymentAlloc.findMany({ where: { projectId: 项目id } })];
  return 们.map((s) => 行.filter((a) => a.stageId === s.id).reduce((n, a) => n + a.amount, 0));
};

describe("存付款阶段", () => {
  it("负责人和财务能建改；别人和直接带编号调都拒", async () => {
    expect(await 存(三段)).toEqual({ ok: true });
    expect(await 金额()).toEqual([300, 600, 100]);
    expect(await 存((await 段们()).map((s) => ({ id: s.id, name: s.name, amount: s.amount, triggerEvent: s.triggerEvent, days: s.days, dayKind: s.dayKind })), 财务)).toEqual({ ok: true });
    expect(await 存(三段, 别人)).toMatchObject({ ok: false });
    expect(await 以(别人, () => 付款情况(别人, 项目id))).toBeNull();
  });
  it("合计不等于应收不让存，写差多少", async () => {
    expect(await 存([{ name: "一", amount: 800 }])).toEqual({ ok: false, error: "各段合计 800 CNY，应收 1,000 CNY，还差 200 CNY" });
    expect(await 存([{ name: "一", amount: 1200 }])).toMatchObject({ error: expect.stringContaining("多了 200 CNY") });
    expect(await 段们()).toHaveLength(0);
  });
  it("签订合同没完成随便改日期；完成后改日期要写原因，带原因和日志", async () => {
    await 存([{ name: "一", amount: 1000, dueDate: "2031-01-02" }]);
    const id = (await 段们())[0].id;
    expect(await 存([{ id, name: "一", amount: 1000, dueDate: "2031-02-02" }])).toEqual({ ok: true });
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
    expect(await 存([{ id, name: "一", amount: 1000, dueDate: "2031-03-02" }])).toEqual({ ok: false, error: 阶段话.要原因 });
    expect(await 存([{ id, name: "一", amount: 1000, dueDate: "2031-03-02" }], 销售, "客户延期")).toEqual({ ok: true });
    expect((await 段们())[0]).toMatchObject({ delayReason: "客户延期", delayedFrom: new Date("2031-02-02T00:00:00+08:00") });
    expect(await prisma.auditLog.count({ where: { action: "payment-stage-save", summary: { contains: "客户延期" } } })).toBe(1);
  });
});

describe("应收变了自动调平", () => {
  const 改应收 = async (n: number) => { await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: n } }); await 以(销售, () => 调平付款阶段(销售, 项目id)); };
  it("变少从最后一段往前减；变多加在没收清的段上", async () => {
    await 存(三段);
    await 改应收(850);
    expect(await 金额()).toEqual([300, 550, 0]);
    await 改应收(1100);
    expect(await 金额()).toEqual([300, 550, 250]);
  });
  it("都收清了变多 = 加一段追加款", async () => {
    await 存(三段);
    await 确认(await 到账(1000));
    await 改应收(1200);
    expect(await 金额()).toEqual([300, 600, 100, 200]);
    expect((await 段们())[3].name).toBe("追加款");
  });
});

describe("到账冲抵", () => {
  beforeEach(async () => { await 存(三段); });
  it("先冲最早没结清的段，一笔拆几段；撤销确认跟着退回", async () => {
    const a = await 到账(500), b = await 到账(450, 1);
    await 确认(a); await 确认(b);
    expect(await 冲()).toEqual([300, 600, 50]);
    expect(await 以(管, () => 撤销回款确认(管, a, "录错了", new Date(T0)))).toMatchObject({ ok: true });
    expect(await 冲()).toEqual([300, 150, 0]);
  });
  it("同一笔重复确认、同时确认，只冲一次", async () => {
    const a = await 到账(500);
    await Promise.all([确认(a), 确认(a)]);
    await 确认(a);
    await Promise.all([以(财务, () => 重冲付款阶段(财务, 项目id)), 以(财务, () => 重冲付款阶段(财务, 项目id))]);
    expect(await 冲()).toEqual([300, 200, 0]);
    expect(await prisma.entPaymentAlloc.count({ where: { paymentId: a } })).toBe(2);
  });
  it("退款先冲预收，不把结清的段打回欠款", async () => {
    const a = await 到账(1100);
    await 确认(a);
    await prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId: a, amount: 100, currency: "CNY", status: "已确认", byUserId: 财务.id } });
    await 以(财务, () => 重冲付款阶段(财务, 项目id));
    expect(await 冲()).toEqual([300, 600, 100]);
  });
  it("财务能改冲哪段，之后自动重算不动它；别人直接调拒", async () => {
    const a = await 到账(100);
    await 确认(a);
    const 末 = (await 段们())[2].id;
    expect(await 以(销售, () => 改冲抵(销售, a, [{ stageId: 末, amount: 100 }]))).toEqual({ ok: false, error: 阶段话.只财务冲 });
    expect(await 以(财务, () => 改冲抵(财务, a, [{ stageId: 末, amount: 200 }]))).toEqual({ ok: false, error: 阶段话.冲多了 });
    expect(await 以(财务, () => 改冲抵(财务, a, [{ stageId: 末, amount: 100 }]))).toEqual({ ok: true });
    await 确认(await 到账(300, 1));
    expect(await 冲()).toEqual([300, 0, 100]);
  });
  it("款齐只看发货前要收的；没有付款阶段不自动判", async () => {
    await 确认(await 到账(800));
    expect((await 以(财务, () => 付款情况(财务, 项目id)))!.按币[0].发货前).toEqual({ 应收: 900, 已收: 800, 还差: 100, 款齐: false });
    await prisma.entPaymentStage.updateMany({ where: { projectId: 项目id }, data: { voidedAt: new Date(T0) } });
    expect((await 以(财务, () => 付款情况(财务, 项目id)))!.按币[0]).toMatchObject({ 合同总额: 1000, 已收: 800, 发货前: null });
  });
});

describe("事件算应收日", () => {
  it("自然日按自然日、工作日跳过周末；事件发生时写上", async () => {
    const 周五 = new Date("2031-03-07T10:00:00+08:00");
    expect(算应收日(周五, 1, "自然日")).toEqual(new Date("2031-03-08T00:00:00+08:00"));
    expect(算应收日(周五, 1, "工作日")).toEqual(new Date("2031-03-10T00:00:00+08:00"));
    await 存(三段);
    expect((await 段们())[1].dueAt).toBeNull();
    await 以(销售, () => 记阶段事件(销售, 项目id, "发货", 周五));
    expect((await 段们())[1]).toMatchObject({ eventAt: 周五, dueAt: new Date("2031-03-10T00:00:00+08:00") });
  });
});

describe("总开关关着", () => {
  it("一次不查、什么都不写", async () => {
    await 存(三段);
    await 开(undefined);
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 500 } });
    await 调平付款阶段(销售, 项目id); await 重冲付款阶段(财务, 项目id); await 记阶段事件(销售, 项目id, "发货", new Date(T0));
    expect(await 付款情况(财务, 项目id)).toBeNull();
    expect(await 金额()).toEqual([300, 600, 100]);
    expect((await 段们())[1].eventAt).toBeNull();
    expect(await 存(三段)).toEqual({ ok: false, error: 阶段话.关着 });
    await 确认(await 到账(500));
    expect(await prisma.entPaymentAlloc.count()).toBe(0);
  });
});
