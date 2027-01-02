/**
 * 外币到账被银行扣手续费（T-1638，E-1674 / E-1703）：到账照记实收，财务记手续费，两样够了就算收齐。
 * 测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }), usePathname: () => "/invoicing", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/ViewAsContext", () => ({ 看别人时收: (C: unknown) => C, useViewAs: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 写xlsx, type 工作表 } from "@/lib/xlsx-write";
import { 导出核对表 } from "@/packs/finance/lib/recon-export";
import { 读核对表, 比对核对表 } from "@/packs/finance/lib/recon-import";
import { 填表 } from "./helpers/recon-seed";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/biz-core/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/biz-core/permissions";
import { 确认回款, 撤销回款确认 } from "@/packs/finance/lib/proof-db";
import { 记手续费, 手续费话 } from "@/packs/finance/lib/bank-fee-db";
import { 列回款 } from "@/packs/finance/lib/payment-db";
import { 回款百分比 } from "@/packs/finance/lib/payment-pct";
import { 回款收齐了, 回款收齐判 } from "@/packs/finance/lib/finance-required";
import { 读财务数据 } from "@/packs/finance/lib/finance-required-db";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 存付款阶段 } from "@/packs/finance/lib/board/stage-db";
import { 付款情况, 读可退 } from "@/packs/finance/lib/board/stage-view-db";
import { 读付款阶段卡 } from "@/packs/finance/lib/board/stage-card";
import { 放行摆数 } from "@/packs/finance/lib/board/shipment-amounts";
import { 读财务总览 } from "@/packs/finance/lib/board/board-sum";
import { 读待办详情 } from "@/packs/finance/lib/board/todo-detail";
import Overview from "@/packs/finance/ui/invoicing/board/Overview";
import { 财务提醒扫一遍 } from "@/packs/finance/lib/board/due-remind";
import { 读项目提成 } from "@/packs/finance/lib/commission-db";
import { 算一份, 一份多收, 拆转抵, type 到账 as 到账型 } from "@/packs/finance/lib/board/money";
import { 手续费合, 手续费抵 } from "@/packs/finance/lib/board/bank-fee";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 教练: 人, 市场: 人, 项目id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 教练 = await 造人("k1", "SALES", "coach"); 市场 = await 造人("m1", "SALES", "marketing_mgr");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", contractAmount: 10000, contractCurrency: "USD", currency: "USD" } })).id;
  await prisma.entProjectFx.create({ data: { projectId: 项目id, currency: "USD", rate: 7, day: 北京日(new Date(T0)) } });
  忘掉企业版范围();
  for (const k of ["finance-mgmt", "invoice-by-amount", "finance-board", "finance-proof"] as const) await 写能力开关(k, true);
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 到账 = async (amount: number, i = 0, 币 = "USD", 确认它 = true) => {
  const id = (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0 + i * 天), currency: 币, amount, fxRate: 币 === "CNY" ? null : 7, userId: 销售.id } })).id;
  if (确认它) expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true });
  return id;
};
const 记 = (id: string, n: number | null, 看到: number | null = null, u: 人 = 财务) => 以(u, () => 记手续费(u, id, n, 看到, new Date(T0)));
const 费 = async (id: string) => (await prisma.entProjectPayment.findUniqueOrThrow({ where: { id } })).bankFee;
const 退 = (paymentId: string, amount: number) => prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId, amount, currency: "USD", reason: "测试", byUserId: 财务.id, status: "已确认" } });
const 存段 = (金额们: number[], 发货前 = true) => 以(销售, () => 存付款阶段(销售, 项目id, 金额们.map((amount, i) => ({ name: `第${i + 1}笔`, amount, triggerEvent: "签约" as const, beforeShip: 发货前 })), { 现在: new Date(T0) }));
const 收齐 = async () => 回款收齐了(await 读财务数据(prisma as never, await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })));

const 总览单 = async () => (await 以(财务, () => 读财务总览(财务 as never)))!.客户.flatMap((c) => c.单).find((x) => x.id === 项目id)!;

describe("记手续费以后就按收齐算", () => {
  it("合同 10,000、到账 9,975、手续费 25：收齐、放行款齐、总览没有余额，到账合计仍是 9,975", async () => {
    expect(await 存段([10000])).toEqual({ ok: true });
    const id = await 到账(9975);
    expect(await 收齐()).toBe(false);
    expect((await 以(财务, () => 放行摆数(财务, 项目id)))!.款齐).toBe(false);
    expect((await 总览单()).手续费).toBeUndefined();

    expect(await 记(id, 25)).toEqual({ ok: true, projectId: 项目id });
    expect(await 收齐()).toBe(true);
    const 放 = (await 以(财务, () => 放行摆数(财务, 项目id)))!;
    expect(放.款齐).toBe(true);
    expect(放.按币[0]).toMatchObject({ 已收: 9975, 发货前应收: 10000, 还差: 0, 手续费: 25 });
    const 单 = await 总览单();
    expect(单.已收).toEqual([{ 币种: "USD", 金额: 9975 }]);
    expect(单.余额.filter((x) => x.金额)).toEqual([]);
    expect(单.手续费).toEqual([{ 币种: "USD", 金额: 25 }]);
    const 笔 = await 列回款(项目id);
    expect(笔[0]).toMatchObject({ amount: 9975, bankFee: 25 });
    expect(回款百分比(笔, { 数: 10000, 币: "USD" }).比).toBe(100);
    expect(回款百分比(笔, { 数: 9980, 币: "USD" }).比).toBe(100);
    expect(回款百分比(笔, { 数: 9500, 币: "USD" }).比).toBe(105);
  });

  it("催款：没记时照催，记了不再催", async () => {
    await 存段([10000]);
    const id = await 到账(9975);
    const 数 = async () => { await prisma.entNotice.deleteMany(); await 财务提醒扫一遍(new Date(T0 + 天 + 10 * 3_600_000)); return prisma.entNotice.count({ where: { title: { startsWith: "款项" } } }); };
    await prisma.entPaymentStage.updateMany({ where: { projectId: 项目id }, data: { dueAt: new Date(T0), dueManual: true } });
    expect(await 数()).toBeGreaterThan(0);
    await 记(id, 25);
    expect(await 数()).toBe(0);
  });

  it("分两笔到账各扣一次：各记各的，加起来算；第二笔的上限扣掉第一笔已记的", async () => {
    const a = await 到账(4980), b = await 到账(4990, 1);
    expect(await 记(a, 20)).toMatchObject({ ok: true });
    expect(await 收齐()).toBe(false);
    expect(await 记(b, 11)).toEqual({ ok: false, error: 手续费话.最多(10, "USD") });
    expect(await 记(b, 10)).toMatchObject({ ok: true });
    expect(await 收齐()).toBe(true);
  });

  it("分段付款：先补前面的段；已冲写真到账，手续费单列，回款行不把手续费算成哪笔钱冲来的", async () => {
    expect(await 存段([3000, 7000])).toEqual({ ok: true });
    const id = await 到账(2975);
    expect(await 记(id, 25)).toMatchObject({ ok: true });
    const 卡 = (await 以(财务, () => 读付款阶段卡(财务 as never, 项目id)))!;
    expect(卡.段们.map((s) => [s.到账, s.已冲, s.手续费])).toEqual([["到齐", 3000, 25], ["没到", 0, undefined]]);
    expect(卡.回款[0].冲.map((x) => x.amount)).toEqual([2975]);
    expect(await prisma.entPaymentAlloc.aggregate({ where: { projectId: 项目id }, _sum: { amount: true } })).toMatchObject({ _sum: { amount: 2975 } });
  });

  it("没记手续费：付款情况里不多字段", async () => {
    await 存段([10000]);
    await 到账(9975);
    const 情 = (await 以(财务, () => 付款情况(财务, 项目id)))!;
    expect(情.按币[0]).not.toHaveProperty("手续费");
    expect(情.按币[0].发货前).toMatchObject({ 已收: 9975, 还差: 25, 款齐: false });
  });
});

describe("拦得住", () => {
  it("超过还差、0、负数、三位小数都拒，库里不变", async () => {
    const id = await 到账(9975);
    expect(await 记(id, 30)).toEqual({ ok: false, error: 手续费话.最多(25, "USD") });
    for (const n of [0, -1, 1.234, Number.NaN]) expect(await 记(id, n), String(n)).toEqual({ ok: false, error: 手续费话.数不对 });
    expect(await 费(id)).toBeNull();
  });
  it("人民币、没确认、已收齐、退光了、合同没这种币、没填合同金额都拒", async () => {
    expect(await 记(await 到账(100, 0, "CNY"), 1)).toEqual({ ok: false, error: 手续费话.人民币 });
    expect(await 记(await 到账(100, 0, "USD", false), 1)).toEqual({ ok: false, error: 手续费话.没确认 });
    expect(await 记(await 到账(100, 0, "EUR"), 1)).toEqual({ ok: false, error: 手续费话.没这种币("EUR") });
    const 退光 = await 到账(50); await 退(退光, 50);
    expect(await 记(退光, 1)).toEqual({ ok: false, error: 手续费话.退光了 });
    const 满 = await 到账(10000);
    expect(await 记(满, 1)).toEqual({ ok: false, error: 手续费话.收齐了 });
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: null } });
    expect(await 记(满, 1)).toEqual({ ok: false, error: 手续费话.没应收 });
  });
  it("销售、教练、市场记不了；公海、回收站里的单记不了；板块关着记不了", async () => {
    const id = await 到账(9975);
    for (const u of [销售, 教练, 市场]) expect(await 记(id, 25, null, u), u.name).toMatchObject({ ok: false });
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: new Date(T0) } });
    expect(await 记(id, 25)).toMatchObject({ ok: false });
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: null, deletedAt: new Date(T0) } });
    expect(await 记(id, 25)).toMatchObject({ ok: false });
    expect(await prisma.$executeRawUnsafe(`UPDATE "Project" SET "deletedAt" = NULL WHERE "id" = ?`, 项目id)).toBe(1);
    await 写能力开关("finance-board", false);
    expect(await 记(id, 25)).toEqual({ ok: false, error: 手续费话.关着 });
    expect((await 列回款(项目id))[0]).not.toHaveProperty("bankFee");
    expect(await 费(id)).toBeNull();
  });
  it("两人同时改：看到的数对不上就拒，不盖掉先存的", async () => {
    const id = await 到账(9975);
    expect(await 记(id, 20)).toMatchObject({ ok: true });
    expect(await 记(id, 25)).toEqual({ ok: false, error: 手续费话.有人改过 });
    expect(await 费(id)).toBe(20);
    expect(await 记(id, 25, 20)).toMatchObject({ ok: true });
    expect(await 记(id, null, 25)).toMatchObject({ ok: true });
    expect(await 费(id)).toBeNull();
    const 志 = await prisma.auditLog.findMany({ where: { action: "payment-bank-fee" }, orderBy: { id: "asc" } });
    expect(志).toHaveLength(3);
    // 日志标题全员可能看到，不写金额
    for (const x of 志) expect(x.summary).not.toMatch(/\d/);
  });
});

describe("只补还差，别的钱数不动", () => {
  it("撤销确认：手续费一起清、写进日志；重新确认后要再记", async () => {
    const id = await 到账(9975);
    await 记(id, 25);
    expect(await 以(管, () => 撤销回款确认(管, id, "确认错了", new Date(T0)))).toMatchObject({ ok: true });
    expect(await 费(id)).toBeNull();
    const 志 = await prisma.auditLog.findFirstOrThrow({ where: { action: "payment-revoke" } });
    expect(JSON.parse(志.detail!)).toMatchObject({ 改前: { 手续费: 25 } });
    expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true });
    expect(await 收齐()).toBe(false);
  });
  it("合同后来改小：多收只看真到账，不把手续费退给客户", async () => {
    await 存段([10000]);
    const id = await 到账(9975);
    await 记(id, 25);
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 9980 } });
    const 可退 = () => 以(财务, async () => (await 读可退(prisma as never, 项目id, false))!.上限.get(id) ?? 0);
    expect(await 可退()).toBe(0);
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 9970 } });
    expect(await 可退()).toBe(500);
  });
  it("提成：记之前和之后一模一样", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 8000, basePriceCurrency: "USD" } });
    const id = await 到账(9975);
    const 提 = () => 以(管, async () => JSON.stringify(await 读项目提成(管, await prisma.project.findUniqueOrThrow({ where: { id: 项目id } }), [], await 权限组织(), (x) => x, prisma as never)));
    const 前 = await 提();
    expect(前).toContain("8000");
    await 记(id, 25);
    expect(await 提()).toBe(前);
  });
});

describe("纯函数", () => {
  const 款 = (id: string, 金额分: number, 费分?: number, x: Partial<到账型> = {}): 到账型 => ({ id, 金额分, 币种: "USD", 汇率: 7, 已确认: true, 时刻: 1, ...(费分 ? { 费分 } : {}), ...x });
  it("没确认的、退光的那笔手续费不算；部分退照算", () => {
    expect(手续费合([款("a", 100, 5), 款("b", 100, 7, { 已确认: false }), 款("c", 100, 9)], [{ paymentId: "c", 金额分: 100, 币种: "USD", 已确认: true }], "USD")).toBe(5);
    expect(手续费合([款("a", 100, 5)], [{ paymentId: "a", 金额分: 40, 币种: "USD", 已确认: true }], "USD")).toBe(5);
  });
  it("补不完的不算预收、不超段", () => {
    const 段 = [{ id: "x", 序: 1, 金额分: 100, 币种: "USD", 发货前要收: true, 质保金: false }, { id: "y", 序: 2, 金额分: 50, 币种: "USD", 发货前要收: false, 质保金: false }];
    expect([...手续费抵(段, new Map([["x", 90], ["y", 45]]), [款("a", 135, 40)], [])]).toEqual([["x", 100], ["y", 50]]);
  });
  it("算一份：余额、折人民币、汇率差都不把手续费混成亏损", () => {
    const r = 算一份({ 应收: [{ 币种: "USD", 分: 1000000 }], 到账们: [款("a", 997500, 2500)], 退款们: [], 赢单汇率: { USD: 7 } });
    expect(r.按币[0]).toMatchObject({ 已收: 997500, 余额: 0, 预收: 0 });
    expect(r.人民币).toMatchObject({ 余额: 0, 预收: 0, 汇率差: 0 });
    expect(一份多收({ 应收: [{ 币种: "USD", 分: 997000 }], 到账们: [款("a", 997500, 2500)], 退款们: [], 结币: null, 赢单汇率: { USD: 7 } }).分到.map((x) => x.分)).toEqual([500]);
  });
  it("老单转抵：手续费只跟一边走，不翻倍", () => {
    const 费们 = (转: number) => 拆转抵([款("a", 100, 5, { 归: "新加的", 转抵分: 转 })], []).到账们.reduce((n, x) => n + (x.费分 ?? 0), 0);
    expect(费们(40)).toBe(5);
    expect(费们(100)).toBe(5);
  });
  it("收齐判：折人民币时手续费跟这笔的汇率；全退光不算收齐", () => {
    const 基 = { 结算: { 状态: null, 金额: null, 币种: null }, 合同: { 数: 700, 币: "CNY" }, 分母率: null, 汇率开着: true, 合同币种数: 1 } as never as Parameters<typeof 回款收齐判>[0];
    const 笔 = (fee?: number) => [{ id: "a", amount: 95, currency: "USD", confirmed: true, fxRate: 7, ...(fee ? { fee } : {}) }];
    expect(回款收齐判({ ...基, 回款们: 笔() }).齐).toBe(false);
    expect(回款收齐判({ ...基, 回款们: 笔(5) }).齐).toBe(true);
    expect(回款收齐判({ ...基, 回款们: 笔(5), 已退: [{ paymentId: "a", currency: "USD", amount: 95 }] }).齐).toBe(false);
  });
});

/** T-1653：「已到／已收」只写真到账，手续费另写；还差、款齐不变 */
describe("已到、已收不含银行手续费（T-1653）", () => {
  const 合同额 = (n: number) => prisma.project.update({ where: { id: 项目id }, data: { contractAmount: n } });
  const 总览 = async () => (await 以(财务, () => 读财务总览(财务 as never)))!;
  /** 合同块那一段的字（页头和客户行也有「已收」） */
  const 单行字 = async () => renderToStaticMarkup(createElement(Overview, { 数据: await 总览() })).replaceAll("<!-- -->", "").replace(/\u00a0/g, " ").split('class="fo-deals"')[1];
  const 段数 = async (类: "到账" | "退款", id: string) => {
    const r = (await 以(财务, () => 读待办详情(财务 as never, 类, id)))!;
    if (!r.ok) throw new Error(r.error);
    return r.段;
  };
  const 退着 = async (paymentId: string, amount: number) => (await prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId, amount, currency: "USD", reason: "测试", byUserId: 财务.id, status: "待确认" } })).id;

  it("应收 1000、到账 980、手续费 20：已到 980、手续费另写、还差 0、仍收齐；合同块和合计已收 980", async () => {
    await 合同额(1000);
    expect(await 存段([1000])).toEqual({ ok: true });
    expect(await 记(await 到账(980), 20)).toMatchObject({ ok: true });
    const d = await 总览(), 单 = (await 总览单());
    expect(单.段[0]).toMatchObject({ 到账: "已到", 已冲: 1000, 手续费: 20 });
    expect(单.余额.filter((x) => x.金额)).toEqual([]);
    expect(单.已收).toEqual([{ 币种: "USD", 金额: 980 }]);
    expect(d.原币).toMatchObject([{ 币种: "USD", 已收: 980, 余额: 0 }]);
    expect(await 收齐()).toBe(true);
    const 字 = await 单行字();
    expect(字).toMatch(/已到 US\$\s?980，银行手续费 US\$\s?20</);
    expect(字).toMatch(/已收 US\$\s?980</);
  });
  it("应收 1000、到账 500、手续费 10：已到 500、手续费 10、还差 490", async () => {
    await 合同额(1000);
    await 存段([1000]);
    await 记(await 到账(500), 10);
    const 单 = await 总览单();
    expect(单.段[0]).toMatchObject({ 到账: "部分", 已冲: 510, 手续费: 10 });
    expect(单.余额).toEqual([{ 币种: "USD", 金额: 490 }]);
    expect(await 单行字()).toMatch(/已到 US\$\s?500，银行手续费 US\$\s?10</);
  });
  it("没手续费：段上没有手续费字段，字和原来一样", async () => {
    await 合同额(1000);
    await 存段([1000]);
    await 到账(500);
    expect((await 总览单()).段[0]).not.toHaveProperty("手续费");
    const 字 = await 单行字();
    expect(字).toMatch(/>已到 US\$\s?500</);
    expect(字).not.toContain("手续费");
    const 新 = await 到账(100, 1, "USD", false);
    expect((await 段数("到账", 新))[0]).not.toHaveProperty("手续费");
  });
  it("一笔跨两段：手续费只挂在补到的那一段", async () => {
    await 合同额(1000);
    await 存段([500, 500]);
    await 记(await 到账(990), 10);
    const 段 = (await 总览单()).段;
    expect(段[0]).not.toHaveProperty("手续费");
    expect(段[1]).toMatchObject({ 到账: "已到", 已冲: 500, 手续费: 10 });
    expect(await 单行字()).toMatch(/已到 US\$\s?490，银行手续费 US\$\s?10</);
  });
  it("两种币：手续费只落在自己币种的段上", async () => {
    await 合同额(1000);
    await 存段([1000]);
    const 首 = await prisma.entPaymentStage.findFirstOrThrow({ where: { projectId: 项目id } });
    await prisma.entPaymentStage.create({ data: { ...首, id: undefined, sort: 首.sort + 1, name: "欧元笔", amount: 300, currency: "EUR", percent: null } });
    await 到账(100, 1, "EUR");
    await 记(await 到账(500), 10);
    const 段 = (await 总览单()).段;
    expect(段.find((s) => s.币种 === "USD")).toMatchObject({ 手续费: 10 });
    expect(段.find((s) => s.币种 === "EUR")).not.toHaveProperty("手续费");
  });
  it("退了一部分款：手续费仍单列；撤销确认后不再算", async () => {
    await 合同额(1000);
    await 存段([1000]);
    const id = await 到账(500);
    await 记(id, 10);
    await 退(id, 100);
    expect((await 总览单()).段[0]).toMatchObject({ 已冲: 410, 手续费: 10 });
    expect(await 单行字()).toMatch(/已到 US\$\s?400，银行手续费 US\$\s?10</);
    await prisma.entRefund.deleteMany({ where: { projectId: 项目id } });
    expect(await 以(管, () => 撤销回款确认(管, id, "确认错了", new Date(T0)))).toMatchObject({ ok: true });
    expect((await 总览单()).段[0]).not.toHaveProperty("手续费");
  });
  it("待办到账：已收不含手续费、还差不变", async () => {
    await 合同额(1000);
    await 存段([1000]);
    await 记(await 到账(500), 10);
    const 新 = await 到账(200, 1, "USD", false);
    expect(await 段数("到账", 新)).toEqual([{ 段: "第1笔", 币种: "USD", 应收: 1000, 已收: 500, 还差: 490, 手续费: 10 }]);
  });
  it("待办退款：已收不含手续费、还差不变", async () => {
    await 合同额(1000);
    await 存段([1000]);
    const id = await 到账(500);
    await 记(id, 10);
    expect(await 段数("退款", await 退着(id, 100))).toEqual([{ 段: "第1笔", 币种: "USD", 应收: 1000, 已收: 500, 还差: 490, 手续费: 10 }]);
  });
  it("看不到金额的角色仍看不到", async () => {
    await 合同额(1000);
    await 存段([1000]);
    await 记(await 到账(500), 10);
    const 新 = await 到账(200, 1, "USD", false);
    for (const u of [销售, 教练, 市场]) {
      expect(await 以(u, () => 读财务总览(u as never)), u.name).toBeNull();
      expect(await 以(u, () => 读待办详情(u as never, "到账", 新)), u.name).toMatchObject({ ok: false });
    }
  });
});

describe("钱到齐了手续费也看得到（T-1754）", () => {
  const 段行 = async () => (await 以(财务, () => 读付款阶段卡(财务, 项目id)))!.段们.map((s) => [s.已冲, s.手续费 ?? 0, s.另记手续费 ?? 0]);
  it("应收 1000：先到 500 记手续费 10，再到 500，段行上还看得到 10，已冲和还差不变", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1000 } });
    expect(await 存段([1000])).toEqual({ ok: true });
    const a = await 到账(500);
    expect(await 记(a, 10)).toMatchObject({ ok: true });
    expect(await 段行()).toEqual([[510, 10, 0]]);
    await 到账(500, 1);
    expect(await 段行()).toEqual([[1000, 0, 10]]);
    expect((await 以(财务, () => 放行摆数(财务, 项目id)))!.按币[0].还差).toBe(0);
  });
  it("两笔都记过手续费、只有一笔用不上：各摆各的段", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1000 } });
    expect(await 存段([500, 500])).toEqual({ ok: true });
    expect(await 记(await 到账(500), 10)).toMatchObject({ ok: true });
    expect(await 记(await 到账(485, 1), 5)).toMatchObject({ ok: true });
    await 到账(10, 2);
    expect(await 段行()).toEqual([[500, 0, 10], [500, 5, 0]]);
  });
  it("两段：补过缺口的手续费后来用不上了，摆在记它那笔回款冲到的段上；退光了就不显示", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1000 } });
    expect(await 存段([500, 500])).toEqual({ ok: true });
    const a = await 到账(500);
    expect(await 记(a, 10)).toMatchObject({ ok: true });
    await 到账(500, 1);
    expect(await 段行()).toEqual([[500, 0, 10], [500, 0, 0]]);
    await 退(a, 500);
    expect((await 段行()).map((x) => [x[1], x[2]])).toEqual([[0, 0], [0, 0]]);
  });
});

describe("财务核对表的回款明细带银行手续费（T-1649）", () => {
  const 时 = new Date(T0 + 2 * 天);
  const 导出 = async () => { const r = await 以(财务, () => 导出核对表(财务, 时)); if (!r.ok) throw new Error(r.error); return r; };
  const 比 = async (字节: Uint8Array) => { const 表 = 读核对表(字节); if (!表.ok) throw new Error(表.error); const r = await 以(财务, () => 比对核对表(财务, 表, 时)); if (!r.ok) throw new Error(r.error); return { ...r, 读版: 表.版本 }; };
  const 回款页 = (改页: (x: 工作表) => 工作表) => (t: 工作表[]) => t.map((x) => (x.名 === "回款明细" ? 改页(x) : x));
  const 造 = async () => { const id = await 到账(9975, 0, "USD"); expect(await 记(id, 25)).toMatchObject({ ok: true }); return id; };

  it("导出有这一列，数和记的一样；原样导回不提示", async () => {
    await 造();
    const { 表们 } = await 导出(), 页 = 表们[1];
    expect(页.行[0][页.表头.indexOf("银行手续费")]).toBe(25);
    const r = await 比(写xlsx(表们));
    expect([r.读版, r.提示, r.整行不写]).toEqual([3, [], []]);
  });

  it("版本 2 的旧表（没有这一列）照样导回", async () => {
    const id = await 造();
    const 旧 = 填表(写xlsx((await 导出()).表们), {}, (t) => 回款页((x) => {
      const j = x.表头.indexOf("银行手续费"), 去 = <T,>(a: readonly T[]) => a.filter((_, i) => i !== j);
      return { ...x, 表头: 去(x.表头), 行: x.行.map((r) => 去(r)) };
    })(t).map((x) => (x.名 === "说明" ? { ...x, 行: x.行.map((r) => (r[0] === "表格版本" ? ["表格版本", "2"] : r)) } : x)));
    const r = await 比(旧);
    expect([r.读版, r.提示, r.整行不写]).toEqual([2, [], []]);
    expect(await 费(id)).toBe(25);
  });

  it("有人改了手续费列：提示这一列不能从表里改，别的格照常比", async () => {
    const id = await 造();
    const 改过 = 填表(写xlsx((await 导出()).表们), { 回款: { [id]: { 回款金额: 9000 } } }, 回款页((x) => ({ ...x, 行: x.行.map((r) => r.map((v, i) => (x.表头[i] === "银行手续费" ? 30 : v))) })));
    const r = await 比(改过);
    expect(r.提示.join()).toContain("银行手续费和系统里记的不一样：这一列不能从表里改");
    expect(r.整行不写).toEqual([]);
    expect(r.格们.map((g) => g.字段)).toEqual(["回款金额"]);
    expect(await 费(id)).toBe(25);
  });
});
