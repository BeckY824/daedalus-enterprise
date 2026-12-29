/**
 * T-1637 分批发货的应收日：没指定按最后一批、指定了按第几批，可从签收起算。情况表一格一条。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
/** 插在「查完再写」中间：动作在事务外读完、进财务写段之前跑一次 */
const 写前 = vi.hoisted(() => ({ fn: null as null | (() => Promise<unknown>) }));
vi.mock("@/lib/project/finance-board/write", async (orig) => {
  const m = await orig<typeof import("@/lib/project/finance-board/write")>();
  const 插队 = async () => { const f = 写前.fn; 写前.fn = null; await f?.(); };
  return {
    ...m,
    按身份写: async (...a: Parameters<typeof m.按身份写>) => { await 插队(); return m.按身份写(...a); },
    按单办: async (...a: Parameters<typeof m.按单办>) => { await 插队(); return m.按单办(...a); },
  };
});
/** 「以他人视角看」 */
const 看别人 = vi.hoisted(() => ({ on: false }));
vi.mock("@/lib/enterprise/view-as", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/view-as")>();
  return { ...m, 视图中跳过: async () => 看别人.on || m.视图中跳过() };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import * as 货 from "@/lib/project/finance-board/shipment-db";
import { 撤销已发货, 撤发话 } from "@/lib/project/finance-board/shipment-unship";
import { 内容版本 } from "@/lib/project/finance-board/content-version";
import { 读组织 } from "@/lib/enterprise/org";
import { 岗位发货单们 } from "@/lib/project/finance-board/shipment-read";
import { 排批次, 起算时刻, 起算叫法 } from "@/lib/project/finance-board/ship-due";
import { 存付款阶段, 算应收日 } from "@/lib/project/finance-board/stage-db";
import { 读发货卡 } from "@/lib/project/finance-board/shipment-card";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 主管: 人, 财务: 人, 生产: 人, 发运: 人, 项目id: string, 客户id: string;
const T0 = new Date(1_900_000_000_000);

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };

const 表单 = (补: Record<string, unknown> = {}) => ({ expectedDay: 北京日(T0), method: "叫车", address: "编造地址", receiverName: "收货甲", receiverPhone: "13800000009", content: "设备一套", ...补 });
const 申请 = (u: 人 = 销售, 补: Record<string, unknown> = {}) => 以(u, () => 货.需要发货(u, 项目id, 表单(补), T0));
const 申请好 = async (补: Record<string, unknown> = {}) => { const r = await 申请(销售, 补); if (!r.ok) throw new Error(r.error); return r.id; };
const 单 = (id: string) => 看全部(() => prisma.entShipment.findUniqueOrThrow({ where: { id } }));
const 项 = () => 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 项目id } }));
const 版 = async (id: string) => 内容版本(await 单(id));
const 备好 = async (id: string, u: 人 = 生产) => { const x = await 看全部(() => prisma.entShipment.findUnique({ where: { id } })); const version = x ? 内容版本(x) : ""; return 以(u, () => 货.货已备好(u, id, version, T0)); };
/** 默认带上页面看到的那一版、判不了时的确认（T-1056 修审：没付款阶段的单张同意要带确认） */
const 放行 = async (id: string, x: Record<string, unknown> = { verdict: "同意" }, u: 人 = 财务) => { const version = await 版(id); return 以(u, () => 货.放行发货(u, id, { version, confirmUnjudged: true, ...x }, T0)); };

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  主管 = await 造人("m1", "测试主管", "SALES", "manager");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  生产 = await 造人("p1", "测试生产甲", "SALES", "admin");
  发运 = await 造人("y1", "测试发运甲", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY" } })).id;
  刷(); 忘掉企业版范围(); mocks.user = { ...管 };
});
afterEach(() => { 看别人.on = false; 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 时 = 3_600_000, 天 = 86_400_000;
const 过 = (ms: number) => new Date(T0.getTime() + ms);
const 名单 = async (ids: string[]) => { await setSetting(指定人键, { 生产: [生产.id], 发运: ids }); 刷(); await 载入能力开关(); };
/** 一批走到已放行 */
const 到放行 = async () => {
  const id = await 申请好();
  expect((await 备好(id)).ok).toBe(true);
  expect((await 放行(id)).ok).toBe(true);
  return id;
};
const 发 = (id: string, ms = 0, u: 人 = 发运, 号 = "编造单号甲") => 以(u, () => 货.点已发货(u, id, { trackingNo: 号 }, 过(ms)));
const 撤 = (id: string, u: 人 = 发运, ms = 时) => 以(u, () => 撤销已发货(u, id, 过(ms)));
const 签 = (id: string, ms = 2 * 时) => 以(销售, () => 货.签收(销售, id, 过(ms)));
const 物流 = async () => { const p = await 项(); return { logisticsStatus: p.logisticsStatus, trackingNo: p.trackingNo }; };
/** 已发的一批；返回发之前项目上的物流 */
const 发好 = async () => { const id = await 到放行(); const 原 = await 物流(); expect((await 发(id)).ok).toBe(true); return { id, 原 }; };
/** 第一批 T0 发出，第二批 T0+1 天发出 */
const 两批 = async () => {
  const 一 = await 发好();
  const 中 = await 物流();
  const 二 = await 到放行();
  expect((await 发(二, 天, 发运, "编造单号乙")).ok).toBe(true);
  return { 一: 一.id, 二, 原: 一.原, 中 };
};
beforeEach(async () => { await 开(true); await 名单([发运.id]); });

const 造段 = async (triggerEvent: string, shipBatch: number | null, 补: Record<string, unknown> = {}) =>
  (await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 1, name: "编造段", amount: 100, currency: "CNY", triggerEvent, shipBatch, days: 10, dayKind: "自然日", source: "手填", ...补 } })).id;
const 看段 = (id: string) => 看全部(() => prisma.entPaymentStage.findUniqueOrThrow({ where: { id }, select: { eventAt: true, dueAt: true } }));
const 该 = (t: Date | null) => ({ eventAt: t, dueAt: t && 算应收日(t, 10, "自然日") });

describe("排批次", () => {
  const 单 = (seq: number, 补: Record<string, unknown> = {}) => ({ seq, status: "已发货", requestedAt: 过(seq * 时), returnedAt: null, shippedAt: 过(seq * 天), signedAt: null, ...补 }) as Parameters<typeof 排批次>[0][number];
  it("取消的不占号", () => {
    expect(排批次([单(1), 单(2, { status: "已取消" }), 单(3)], null).map((b) => [b.批, b.shippedAt])).toEqual([[1, 过(天)], [2, 过(3 * 天)]]);
  });
  it("第一批退回后重发的顶第一批的号，日子一直是原来那天；原来没签收的用重发这张的签收日", () => {
    const 退 = 单(1, { returnedAt: 过(2 * 天) });
    const 没发 = 单(2, { status: "待备货", requestedAt: 过(3 * 天), shippedAt: null });
    expect(排批次([退, 没发], null)).toEqual([{ 批: 1, shippedAt: 过(天), signedAt: null }]);
    expect(排批次([退, { ...没发, shippedAt: 过(4 * 天) }], null)).toEqual([{ 批: 1, shippedAt: 过(天), signedAt: null }]);
    expect(排批次([退, { ...没发, shippedAt: 过(4 * 天), signedAt: 过(5 * 天) }], null)).toEqual([{ 批: 1, shippedAt: 过(天), signedAt: 过(5 * 天) }]);
  });
  it("退回之前就提了的第二批仍是第二批", () => {
    expect(排批次([单(1, { returnedAt: 过(3 * 天) }), 单(2)], null).map((b) => b.批)).toEqual([1, 2]);
  });
  it("交付以后补发的不算", () => {
    expect(排批次([单(1), 单(2, { requestedAt: 过(5 * 天), shippedAt: 过(6 * 天) })], 过(4 * 天))).toHaveLength(1);
  });
  it("交付以后提的补发，交付改回以后也不算新的一批", () => {
    expect(排批次([单(1), 单(2, { requestedAt: 过(5 * 天), shippedAt: 过(6 * 天), afterClose: true })], null)).toHaveLength(1);
  });
  it("正式的撤回了、补的那张发出了：按补的那张算", () => {
    const 补 = 单(2, { requestedAt: 过(5 * 天), shippedAt: 过(6 * 天), afterClose: true });
    expect(起算时刻(排批次([单(1, { status: "已安排", shippedAt: null }), 补], 过(4 * 天)), "发货", null)).toEqual(过(6 * 天));
    expect(起算时刻(排批次([单(1, { status: "已取消" }), 补], 过(4 * 天)), "发货", null)).toEqual(过(6 * 天));
  });
  it("没指定取最后一批，指定了取那一批，没到的批没有时刻", () => {
    const 批们 = 排批次([单(1, { signedAt: 过(3 * 天) }), 单(2)], null);
    expect(起算时刻(批们, "发货", null)).toEqual(过(2 * 天));
    expect(起算时刻(批们, "发货", 1)).toEqual(过(天));
    expect(起算时刻(批们, "签收", null)).toEqual(过(3 * 天));
    expect([起算时刻(批们, "签收", 2), 起算时刻(批们, "发货", 3)]).toEqual([null, null]);
  });
  it("叫法写清哪一批", () => {
    expect([起算叫法("签收", 1), 起算叫法("发货", null), 起算叫法("验收", null)]).toEqual(["第 1 批签收", "最后一批发货", "验收"]);
  });
});

describe("跟着发货单走", () => {
  it("没指定：第一批发出按第一批，第二批发出后挪到第二批；撤回第二批回到第一批", async () => {
    const 尾 = await 造段("发货", null);
    await 发好();
    expect(await 看段(尾)).toEqual(该(T0));
    const 二 = await 到放行();
    expect((await 发(二, 天, 发运, "编造单号乙")).ok).toBe(true);
    expect(await 看段(尾)).toEqual(该(过(天)));
    expect((await 撤(二, 发运, 天 + 时)).ok).toBe(true);
    expect(await 看段(尾)).toEqual(该(T0));
  });
  it("两段各指定一批、都从签收起算：各按各的签收日，没签收的没有应收日", async () => {
    const 甲 = await 造段("签收", 1), 乙 = await 造段("签收", 2, { sort: 2 });
    const x = await 两批();
    expect([await 看段(甲), await 看段(乙)]).toEqual([该(null), 该(null)]);
    expect((await 签(x.一, 2 * 天)).ok).toBe(true);
    expect([await 看段(甲), await 看段(乙)]).toEqual([该(过(2 * 天)), 该(null)]);
    expect((await 签(x.二, 5 * 天)).ok).toBe(true);
    expect([await 看段(甲), await 看段(乙)]).toEqual([该(过(2 * 天)), 该(过(5 * 天))]);
  });
  it("指定第 2 批，撤回第二批已发货：清空", async () => {
    const 乙 = await 造段("发货", 2);
    const x = await 两批();
    expect(await 看段(乙)).toEqual(该(过(天)));
    expect((await 撤(x.二, 发运, 天 + 时)).ok).toBe(true);
    expect(await 看段(乙)).toEqual(该(null));
  });
  it("手填过应收日的不动；已到齐的不动；部分到账的照挪", async () => {
    const 手填 = await 造段("发货", null, { dueManual: true, dueAt: 过(30 * 天) });
    const 齐 = await 造段("发货", null, { sort: 2 }), 半 = await 造段("发货", null, { sort: 3 });
    await 发好();
    const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, amount: 150, currency: "CNY", paidAt: T0, confirmedAt: T0 } });
    for (const [stageId, amount] of [[齐, 100], [半, 50]] as const) await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 款.id, stageId, amount } });
    const 二 = await 到放行();
    expect((await 发(二, 天, 发运, "编造单号乙")).ok).toBe(true);
    expect((await 看段(手填)).dueAt).toEqual(过(30 * 天));
    expect(await 看段(齐)).toEqual(该(T0));
    expect(await 看段(半)).toEqual(该(过(天)));
  });
  it("到账加手续费够了的段，发下一批不动；差一分的照挪", async () => {
    const 齐 = await 造段("发货", null, { currency: "USD" }), 半 = await 造段("发货", null, { sort: 2, currency: "EUR" });
    await 发好();
    for (const [stageId, currency, bankFee] of [[齐, "USD", 2.5], [半, "EUR", 2.49]] as const) {
      const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, amount: 97.5, currency, fxRate: 7, paidAt: T0, confirmedAt: T0, bankFee } });
      await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 款.id, stageId, amount: 97.5 } });
    }
    expect((await 发(await 到放行(), 天, 发运, "编造单号乙")).ok).toBe(true);
    expect(await 看段(齐)).toEqual(该(T0));
    expect(await 看段(半)).toEqual(该(过(天)));
  });
  it("分了原来的和新加的两份：新加的到账带的手续费补新加的段，不补原来的", async () => {
    const 原 = await 造段("发货", null, { currency: "USD", part: "原来的" }), 新 = await 造段("发货", null, { sort: 2, currency: "USD", part: "新加的" });
    await 发好();
    const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, amount: 97.5, currency: "USD", fxRate: 7, paidAt: T0, confirmedAt: T0, bankFee: 2.5, part: "新加的" } });
    await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 款.id, stageId: 新, amount: 97.5 } });
    expect((await 发(await 到放行(), 天, 发运, "编造单号乙")).ok).toBe(true);
    expect(await 看段(新)).toEqual(该(T0));
    expect(await 看段(原)).toEqual(该(过(天)));
  });
  it("指定第 1 批：第一批撤回再取消，第二批顶上来，应收日当场跟着算", async () => {
    const 段 = await 造段("发货", 1);
    const { id } = await 发好();
    expect((await 发(await 到放行(), 天, 发运, "编造单号乙")).ok).toBe(true);
    expect((await 撤(id)).ok).toBe(true);
    expect(await 看段(段)).toEqual(该(null));
    expect(await 以(销售, () => 货.取消发货(销售, id, "编造原因", 过(2 * 天)))).toMatchObject({ ok: true });
    expect(await 看段(段)).toEqual(该(过(天)));
  });
  it("到账冲了一部分：撤回再取消，日子留着接着催；第二批顶上来的照挪", async () => {
    const 段 = await 造段("发货", null, { currency: "USD" });
    const { id } = await 发好();
    const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, amount: 40, currency: "USD", fxRate: 7, paidAt: T0, confirmedAt: T0 } });
    await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 款.id, stageId: 段, amount: 40 } });
    expect((await 撤(id)).ok).toBe(true);
    expect(await 看段(段)).toEqual(该(T0));
    expect(await 以(销售, () => 货.取消发货(销售, id, "编造原因", 过(2 * 时)))).toMatchObject({ ok: true });
    expect(await 看段(段)).toEqual(该(T0));
    const 新 = await 申请好(); if ((await 单(新)).status === "待备货") expect((await 备好(新)).ok).toBe(true); // 上一张备好的货留着，新单可能直接是备好
    expect((await 放行(新)).ok).toBe(true);
    expect((await 发(新, 天, 发运, "编造单号乙")).ok).toBe(true);
    expect(await 看段(段)).toEqual(该(过(天)));
  });
  it.each([["冲过账的留着", true], ["没冲过账的照旧空着", false]])("撤回取消后财务只改段名保存：%s；改成还没发的那批就空", async (_, 冲) => {
    const 段 = await 造段("发货", null, { amount: 10000 });
    const { id } = await 发好();
    if (冲) {
      const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, amount: 40, currency: "CNY", paidAt: T0, confirmedAt: T0 } });
      await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 款.id, stageId: 段, amount: 40 } });
    }
    expect((await 撤(id)).ok).toBe(true);
    expect(await 以(销售, () => 货.取消发货(销售, id, "编造原因", 过(2 * 时)))).toMatchObject({ ok: true });
    const 前 = await 看段(段), 空 = { eventAt: null, dueAt: null };
    expect(前).toEqual(冲 ? 该(T0) : 空);
    const 行 = await prisma.entPaymentStage.findUniqueOrThrow({ where: { id: 段 } });
    const 存 = (补: Record<string, unknown>) => 以(财务, () => 存付款阶段(财务, 项目id, [{ id: 段, name: "改过的段名", amount: 10000, triggerEvent: "发货", days: 行.days, dayKind: 行.dayKind, ...补 } as never], { 原因: "编造原因", 现在: 过(3 * 时) }));
    expect(await 存({})).toEqual({ ok: true });
    expect(await 看段(段)).toEqual(前);
    expect(await 存({ shipBatch: 3 })).toEqual({ ok: true });
    expect(await 看段(段)).toEqual(空);
  });
  it("新加的钱整笔转抵了原来的：手续费跟着补原来的段，已到齐不再挪", async () => {
    const 原 = await 造段("发货", null, { currency: "USD", part: "原来的" }); await 造段("发货", null, { sort: 2, currency: "USD", part: "新加的" });
    await 发好();
    const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, amount: 97.5, currency: "USD", fxRate: 7, paidAt: T0, confirmedAt: T0, bankFee: 2.5, part: "新加的", offsetAmount: 97.5 } });
    await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 款.id, stageId: 原, amount: 97.5 } });
    expect((await 发(await 到放行(), 天, 发运, "编造单号乙")).ok).toBe(true);
    expect(await 看段(原)).toEqual(该(T0));
  });
  it("去掉客户退回：重发那张成了新的一批，应收日当场挪", async () => {
    const 段 = await 造段("发货", null);
    const { id } = await 发好();
    const { 客户退回 } = await import("@/lib/project/finance-board/shipment-return");
    const 退 = (因: string | null, t: Date) => 以(销售, () => 客户退回(销售, id, 因, t));
    expect(await 退("编造原因", 过(时))).toMatchObject({ ok: true });
    await 系统写(() => 看全部(() => prisma.entShipment.updateMany({ where: { id }, data: { returnedAt: T0 } })));
    expect((await 发(await 到放行(), 天, 发运, "编造单号乙")).ok).toBe(true);
    expect(await 看段(段)).toEqual(该(T0));
    expect(await 退(null, 过(2 * 天))).toMatchObject({ ok: true });
    expect(await 看段(段)).toEqual(该(过(天)));
  });
  it("交付以后提的补发记下来；没交付的不记", async () => {
    const { id } = await 发好();
    expect((await 单(id)).afterClose).toBe(false);
    await 系统写(() => 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { closedAt: 过(-时), result: "交付结清" } })));
    const r = await 申请();
    expect(r.ok && (await 单(r.id)).afterClose).toBe(true);
  });
});
