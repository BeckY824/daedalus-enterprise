/**
 * 付款阶段卡（T-1056 界面-04）：整表保存不丢段、合计不等被拒、别的销售读不到调不动、多收两颗只财务可用。
 * 数据都是编的；时间用注入的固定毫秒数。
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
import { 确认回款 } from "@/packs/finance/lib/proof-db";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 读付款阶段卡 } from "@/packs/finance/lib/board/stage-card";
import { 存付款阶段Action, 改冲抵Action } from "@/packs/finance/ui/projects/id/finance/stage-actions";
import { 转抵多收 } from "@/packs/finance/ui/projects/id/finance/surplus-actions";
import type { 阶段输入 } from "@/packs/finance/lib/board/stage-db";
import { 退多收 } from "@/packs/finance/lib/board/stage-view-db";
import { 北京日 } from "./helpers/beijing-date";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 别人: 人, 项目id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const [远日, 改后日] = [400, 431].map((n) => 北京日(T0 + n * 天));
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean | undefined) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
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
  await 记启用时间(new Date(T0 - 天)); // 默认是开通后的新单
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 两段: 阶段输入[] = [
  { name: "预付", percent: 30, triggerEvent: "签约", beforeShip: true },
  { name: "尾款", percent: 70, triggerEvent: "指定日期", dueDate: 远日 },
];
const 读 = (u: 人 = 销售, id = 项目id) => 以(u, () => 读付款阶段卡(u, id));
const 存 = (行: 阶段输入[], u: 人 = 销售, 原因?: string) => 以(u, () => 存付款阶段Action(项目id, 行, 原因));
/** 卡上读回来的段原样交回去 */
const 回行 = async (): Promise<阶段输入[]> => (await 读())!.段们.map((s) => ({ id: s.id, name: s.name, ...(s.percent != null ? { percent: s.percent } : { amount: s.amount }), currency: s.currency, triggerEvent: s.triggerEvent, days: s.days, dayKind: s.dayKind, dueDate: s.手填日 ? s.dueDate : null, retention: s.retention, beforeShip: s.beforeShip }));
const 到账并确认 = async (amount: number) => {
  const id = (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "CNY", amount, userId: 销售.id } })).id;
  expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true });
  return id;
};

describe("付款阶段卡", () => {
  it("总开关关着不下发、动作不写", async () => {
    await 开(false);
    expect(await 读()).toBeNull();
    expect(await 存(两段)).toMatchObject({ ok: false });
    expect(await prisma.entPaymentStage.count()).toBe(0);
  });
  it("没有段的新单：卡在、没段、不是老单", async () => {
    expect(await 读()).toMatchObject({ 段们: [], 老单: false, 能改: true, 能冲: false, 能选多收: false });
  });
  it("整表保存不丢段", async () => {
    expect(await 存(两段)).toEqual({ ok: true });
    const 前 = await 回行();
    expect(await 存(前.map((x, i) => (i ? x : { ...x, name: "定金" })))).toEqual({ ok: true });
    const 后 = (await 读())!.段们;
    expect(后.map((s) => s.id)).toEqual(前.map((x) => x.id));
    expect(后.map((s) => [s.name, s.amount, s.percent, s.dueDate, s.到账])).toEqual([["定金", 300, 30, null, "没到"], ["尾款", 700, 70, 远日, "没到"]]);
  });
  it("合计不等于应收被拒，原话带回", async () => {
    expect(await 存([{ name: "一", amount: 800 }])).toEqual({ ok: false, error: "各段合计 800 CNY，应收 1,000 CNY，还差 200 CNY" });
    expect(await prisma.entPaymentStage.count()).toBe(0);
  });
  it("两个人同时改：A 加了一段，B 拿旧表存，合计对得上也拒，A 的段还在", async () => {
    expect(await 存(两段)).toEqual({ ok: true });
    const 版 = (await 读())!.版, 旧表 = await 回行();
    const 加 = [{ ...旧表[0] }, { ...旧表[1], percent: 60 }, { name: "进度款", percent: 10 }];
    expect(await 以(财务, () => 存付款阶段Action(项目id, 加, "", 版))).toEqual({ ok: true });
    expect(await 以(销售, () => 存付款阶段Action(项目id, 旧表, "", 版))).toEqual({ ok: false, error: "有人刚改过付款阶段，刷新后再改" });
    expect((await 读())!.段们.map((s) => s.name)).toEqual(["预付", "尾款", "进度款"]);
    expect(await 以(销售, async () => 存付款阶段Action(项目id, await 回行(), "", (await 读())!.版))).toEqual({ ok: true });
  });
  it("打开时还没有段，别人先建了：旧的空版本被拒", async () => {
    const 版 = (await 读())!.版;
    expect(await 存(两段)).toEqual({ ok: true });
    expect(await 以(销售, () => 存付款阶段Action(项目id, 两段, "", 版))).toMatchObject({ ok: false, error: "有人刚改过付款阶段，刷新后再改" });
  });
  it("开没开：有效发票从第一段往后盖，作废不算、红字减", async () => {
    expect(await 存(两段)).toEqual({ ok: true });
    const 开 = async () => (await 读())!.段们.map((s) => s.开票);
    const 票 = (amount: number, voidedAt: Date | null = null) => prisma.entProjectInvoice.create({ data: { projectId: 项目id, amount, currency: "CNY", voidedAt } });
    expect(await 开()).toEqual(["没开", "没开"]);
    await 票(900, new Date(T0));
    expect(await 开()).toEqual(["没开", "没开"]);
    await 票(400);
    expect(await 开()).toEqual(["已开", "部分开"]);
    await 票(-200);
    expect(await 开()).toEqual(["部分开", "没开"]);
    await 票(800);
    expect(await 开()).toEqual(["已开", "已开"]);
  });
  it("只手填过已开票金额的老单：卡顶说旧登记，各段不标开没开；录过发票就不说", async () => {
    await 存(两段);
    await prisma.project.update({ where: { id: 项目id }, data: { invoicedAmount: 400 } });
    let 卡 = (await 读())!;
    expect(卡.旧开票).toEqual({ 金额: 400, 币种: "CNY" });
    expect(卡.段们.map((s) => s.开票)).toEqual([null, null]);
    await prisma.entProjectInvoice.create({ data: { projectId: 项目id, amount: 100, currency: "CNY", voidedAt: new Date(T0) } });
    卡 = (await 读())!;
    expect(卡.旧开票).toBeNull();
    expect(卡.段们.map((s) => s.开票)).toEqual(["没开", "没开"]);
  });
  it("签订合同完成后改应收日要写原因", async () => {
    await 存(两段);
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货", createdAt: new Date(T0 + 天) } });
    expect((await 读())!.要原因).toBe(true);
    const 行 = (await 回行()).map((x, i) => (i ? { ...x, dueDate: 改后日 } : x));
    expect(await 存(行)).toEqual({ ok: false, error: "签订合同已经完成，改应收日要写原因" });
    expect(await 存(行, 销售, "客户延期")).toEqual({ ok: true });
    expect((await 读())!.段们[1].dueDate).toBe(改后日);
  });
  it("别的销售读不到、调动作被拒", async () => {
    await 存(两段);
    const 款 = await 到账并确认(300);
    expect(await 读(别人)).toBeNull();
    expect(await 存(await 回行(), 别人)).toMatchObject({ ok: false });
    expect(await 以(别人, () => 改冲抵Action(款, []))).toMatchObject({ ok: false });
    expect(await 以(别人, () => 转抵多收(项目id, "CNY"))).toMatchObject({ ok: false });
  });
  it("改冲抵只财务能办，卡上看得到冲到哪", async () => {
    await 存(两段);
    const 款 = await 到账并确认(300);
    const [一, 二] = (await 读())!.段们;
    expect((await 读())!.回款).toMatchObject([{ id: 款, amount: 300, 冲: [{ stageId: 一.id, amount: 300 }] }]);
    expect(await 以(销售, () => 改冲抵Action(款, [{ stageId: 二.id, amount: 300 }]))).toEqual({ ok: false, error: "改冲哪一段只有财务能办" });
    expect(await 以(财务, () => 改冲抵Action(款, [{ stageId: 二.id, amount: 300 }]))).toEqual({ ok: true });
    const 卡 = (await 读(财务))!;
    expect(卡.能冲).toBe(true);
    expect(卡.回款[0].冲).toEqual([{ stageId: 二.id, amount: 300 }]);
    expect(卡.段们.map((s) => [s.已冲, s.到账])).toEqual([[0, "没到"], [300, "部分"]]);
  });
  it("改冲抵：打开框以后别人改过就拒，库里不变", async () => {
    await 存(两段);
    const 款 = await 到账并确认(300);
    const [一, 二] = (await 读())!.段们;
    const 看到 = (await 读(财务))!.回款[0].见;
    expect(await 以(财务, () => 改冲抵Action(款, [{ stageId: 二.id, amount: 300 }], 看到))).toEqual({ ok: true });
    const 库 = () => prisma.entPaymentAlloc.findMany({ orderBy: { id: "asc" } });
    const 前 = await 库();
    expect(await 以(财务, () => 改冲抵Action(款, [{ stageId: 一.id, amount: 100 }], 看到))).toEqual({ ok: false, error: "冲抵刚改过，刷新再看" });
    expect(await 以(财务, () => 改冲抵Action(款, [], 看到))).toEqual({ ok: false, error: "冲抵刚改过，刷新再看" });
    expect(await 库()).toEqual(前);
    const 新看到 = (await 读(财务))!.回款[0].见;
    expect(await 以(财务, () => 改冲抵Action(款, [{ stageId: 一.id, amount: 100 }], 新看到))).toEqual({ ok: true });
  });
  it("多收两颗只财务可用", async () => {
    await 存(两段);
    await 到账并确认(1200);
    expect((await 读())!).toMatchObject({ 能选多收: false });
    const 卡 = (await 读(财务))!;
    expect(卡.能选多收).toBe(true);
    expect(卡.币们[0].多收).toMatchObject({ 金额: 200 });
    expect(await 以(销售, () => 转抵多收(项目id, "CNY"))).toMatchObject({ ok: false });
    expect(await prisma.entRefund.count()).toBe(0);
    expect(await 以(财务, () => 转抵多收(项目id, "CNY"))).toEqual({ ok: false, error: "这笔多收没有能抵的欠款，只能退" });
    // 卡上的「退款」：能退哪几笔和退款卡同一套；销售拿不到
    expect((await 读(财务))!.退款?.可退.map((r) => r.currency)).toEqual(["CNY"]);
    expect((await 读(销售))!.退款).toBeNull();
    expect(await 以(财务, () => 退多收(财务, 项目id, "CNY", new Date(T0)))).toEqual({ ok: true });
    expect((await 读(财务))!.退款).toBeNull();
    expect(await prisma.entRefund.findMany()).toMatchObject([{ status: "待确认", amount: 200 }]);
  });
  it("老单没有阶段：标老单", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货", createdAt: new Date(T0 - 10 * 天) } });
    expect(await 读()).toMatchObject({ 段们: [], 老单: true });
  });
  it("平台单、没有应收的单不画卡", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: null } });
    expect(await 读()).toBeNull();
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1000 } });
    await prisma.entProjectFinance.upsert({ where: { projectId: 项目id }, create: { projectId: 项目id, platformOrder: true }, update: { platformOrder: true } });
    expect(await 读()).toBeNull();
  });
});
