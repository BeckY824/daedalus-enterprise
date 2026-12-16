/**
 * 1217A-191 赢单日汇率：合同金额、结算金额折人民币。
 *   一、纯计算（人民币不显示、没率不进合计、多币种）二、登记 + 补取（取不到不拦、退回再进）三、录并锁定（谁能录、直接调、已锁）四、谁能看、关着对拍
 * 日期由「最近一个周五」推出，时钟用假 Date，取汇率注入假源，不连真网。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import usdRaw from "./fixtures/fx/usd.json";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/enterprise/field-perm", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/field-perm")>();
  return { ...m, 字段权限of: async () => (_: string) => "改" };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 读组织于 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 北京日, 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 登记赢单汇率, 补取赢单汇率, 录赢单汇率, 重取赢单汇率, 解锁赢单汇率, 读赢单汇率 } from "@/lib/project/order-fx-db";
import { 折人民币格of, 规整赢单汇率, 赢单汇率说明, 汇率没录话 } from "@/lib/project/order-fx";
import { 空跑赢单汇率 } from "@/lib/project/order-fx-dryrun";

const add = (day: string, n: number): string => 北京日(new Date(北京时刻(day).getTime() + n * 86400000));
let FRI = 北京日期(-6);
while (new Date(北京时刻(FRI).getTime() + 8 * 3600000).getUTCDay() !== 5) FRI = add(FRI, -1);
type Raw = { pair: string; records: { off: number; values: string[] }[] };
const mk = (r: Raw) => ({ head: { rep_code: "200" }, data: { searchlist: [r.pair] }, records: r.records.map((x) => ({ date: add(FRI, x.off), values: x.values })) });
const usd = mk(usdRaw as Raw);
const val = (b: ReturnType<typeof mk>, day: string): number => Number(b.records.find((r) => r.date === day)!.values[0]);
const server = (b: ReturnType<typeof mk>) =>
  vi.fn(async (url: string | URL | Request) => {
    const u = new URL(String(url));
    const s = u.searchParams.get("startDate")!;
    const e = u.searchParams.get("endDate")!;
    return new Response(JSON.stringify({ ...b, records: b.records.filter((r) => r.date >= s && r.date <= e) }), { status: 200 });
  });
const 挂了 = () => vi.fn(async () => { throw new Error("down"); });
const 此刻 = (): Date => 北京时刻(`${FRI} 12:00`);
const deps = (f: unknown) => ({ now: 此刻, fetchImpl: f as typeof fetch, cache: undefined });

describe("一、纯计算", () => {
  const 行 = (currency: string, rate: number | null) => ({ currency, rate, day: FRI, rateDay: FRI, source: "auto" as const, 确认人: null, 确认于: null });
  it("人民币单不显示；外币有率折进去；没率的不进合计、写明币种", () => {
    expect(折人民币格of([{ 币: "CNY", 数: 100 }], [])).toEqual({ 种: "无" });
    expect(折人民币格of([], [])).toEqual({ 种: "无" });
    expect(折人民币格of([{ 币: "USD", 数: 100 }], [行("USD", 7)])).toEqual({ 种: "有", 合计: 700, 没录: [] });
    expect(折人民币格of([{ 币: "USD", 数: 100 }], [行("USD", null)])).toEqual({ 种: "有", 合计: 0, 没录: ["USD"] });
    expect(折人民币格of([{ 币: "USD", 数: 100 }], [])).toEqual({ 种: "有", 合计: 0, 没录: ["USD"] });
  });
  it("多币种合同：有率的折、没率的单列；人民币那份原样加", () => {
    const r = 折人民币格of([{ 币: "CNY", 数: 50 }, { 币: "USD", 数: 10 }, { 币: "JPY", 数: 1000 }], [行("USD", 7), 行("JPY", null)]);
    expect(r).toEqual({ 种: "有", 合计: 120, 没录: ["JPY"] });
    expect(汇率没录话).toBe("汇率没录，没算进合计");
  });
  it("校验与说明", () => {
    expect(规整赢单汇率(7.1)).toEqual({ rate: 7.1 });
    for (const x of [0, -1, 1001, Number.NaN, "7", null]) expect("error" in 规整赢单汇率(x)).toBe(true);
    expect(赢单汇率说明(行("USD", null), "美元")).toBe("汇率没录");
    expect(赢单汇率说明({ ...行("USD", 7.1), 确认人: "财务甲" }, "美元")).toContain("财务甲已确认");
  });
});

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 销管: 人, 财务: 人, 管: 人, 外人: 人;
let 项目id = "";
const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开财务 = async (on: boolean) => { await 写能力开关("finance-mgmt", on); await 写能力开关("payment-fx", on); };
const 进订单 = (日: Date = 此刻()) => prisma.$transaction((tx) => 登记赢单汇率(tx, 项目id, { phase: "商机" }, { phase: "订单" }, 日));
const 行们 = () => prisma.entProjectFx.findMany({ where: { projectId: 项目id }, orderBy: { currency: "asc" } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(此刻());
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  外人 = await 造人("s2", "测试销售乙", "SALES", "sales");
  销管 = await 造人("sm", "测试销管", "MANAGER", "sales_mgr");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  const p = await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 1000, contractCurrency: "USD", settleAmount: 900000, settleCurrency: "JPY", settleStatus: "待确认" } });
  项目id = p.id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(() => { vi.useRealTimers(); });

describe("二、登记 + 补取", () => {
  it("进订单：合同币种、结算币种各一行（不连网）；补取按进订单那天取，来源自动", async () => {
    await 开财务(true);
    expect(await 进订单()).toBe(true);
    expect((await 行们()).map((r) => [r.currency, r.rate, r.day])).toEqual([["JPY", null, FRI], ["USD", null, FRI]]);
    const f = server(usd);
    const 取 = await 补取赢单汇率(项目id, deps(f));
    expect(取).toBeGreaterThanOrEqual(1);
    const u = await prisma.entProjectFx.findUniqueOrThrow({ where: { projectId_currency: { projectId: 项目id, currency: "USD" } } });
    expect(u).toMatchObject({ rate: val(usd, FRI), rateDay: FRI, source: "auto", confirmedAt: null });
  });
  it("取不到：不抛、不拦推进，行里 rate 空（汇率没录）", async () => {
    await 开财务(true);
    await 进订单();
    expect(await 补取赢单汇率(项目id, deps(挂了()))).toBe(0);
    expect((await 行们()).every((r) => r.rate === null)).toBe(true);
  });
  it("人民币单：不登记；没外币 = 返回 false", async () => {
    await 开财务(true);
    await prisma.project.update({ where: { id: 项目id }, data: { contractCurrency: "CNY", settleCurrency: "CNY" } });
    expect(await 进订单()).toBe(false);
    expect(await 行们()).toHaveLength(0);
  });
  it("退回再进：没确认的换日期重取；已确认的不动", async () => {
    await 开财务(true);
    await 进订单();
    await 补取赢单汇率(项目id, deps(server(usd)));
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.77))).toMatchObject({ ok: true });
    const 次日 = 北京时刻(`${add(FRI, 3)} 12:00`);
    await 进订单(次日);
    const 们 = await 行们();
    expect(们.find((r) => r.currency === "USD")).toMatchObject({ rate: 7.77, day: FRI });
    expect(们.find((r) => r.currency === "JPY")).toMatchObject({ rate: null, day: add(FRI, 3) });
  });
  it("关着对拍：不登记、不取、读不到", async () => {
    await 开财务(false);
    expect(await 进订单()).toBe(false);
    const f = server(usd);
    expect(await 补取赢单汇率(项目id, deps(f))).toBe(0);
    expect(f).not.toHaveBeenCalled();
    expect(await 行们()).toHaveLength(0);
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7))).toMatchObject({ ok: false });
  });
});

describe("三、录并锁定", () => {
  beforeEach(async () => { await 开财务(true); await 进订单(); });
  it("财务录：存率、来源财务录、确认人时刻、写操作日志；已锁再录拒", async () => {
    const r = await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.2, 此刻()));
    expect(r).toMatchObject({ ok: true, rate: 7.2 });
    expect(await prisma.entProjectFx.findUniqueOrThrow({ where: { projectId_currency: { projectId: 项目id, currency: "USD" } } })).toMatchObject({ rate: 7.2, source: "manual", confirmedById: 财务.id });
    expect(await prisma.auditLog.count({ where: { action: "order-fx-confirm" } })).toBe(1);
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.3))).toMatchObject({ ok: false });
    expect(await 以(管, () => 录赢单汇率(管, 项目id, "USD", 7.3))).toMatchObject({ ok: false });
  });
  it("系统管理员能录；销售、销售管理、外人直接调也拦", async () => {
    for (const u of [销售, 销管, 外人]) expect(await 以(u, () => 录赢单汇率(u, 项目id, "JPY", 0.05))).toMatchObject({ ok: false });
    expect(await 以(管, () => 录赢单汇率(管, 项目id, "JPY", 0.05))).toMatchObject({ ok: true });
    expect(await prisma.entProjectFx.count({ where: { confirmedAt: { not: null } } })).toBe(1);
  });
  it("录的值不合法拒；没有的币种拒", async () => {
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 0))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "EUR", 7))).toMatchObject({ ok: false });
  });
  it("重取：财务能点、销售拦；撤销结算确认走的解锁让它能再录", async () => {
    expect(await 以(销售, () => 重取赢单汇率(销售, 项目id, deps(server(usd))))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 重取赢单汇率(财务, 项目id, deps(server(usd))))).toMatchObject({ ok: true });
    await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.2));
    expect(await prisma.$transaction((tx) => 解锁赢单汇率(tx, 项目id))).toBe(1);
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.3))).toMatchObject({ ok: true, rate: 7.3 });
  });
});

describe("四、谁看得到、空跑", () => {
  it("读：能录只给财务和系统管理员；没外币行 / 关着 = undefined", async () => {
    await 开财务(true);
    await 进订单();
    const org = await 读组织于(prisma);
    const 叫 = (id: string | null) => id;
    expect((await 读赢单汇率(prisma, 财务, org, 项目id, 叫))?.能录).toBe(true);
    expect((await 读赢单汇率(prisma, 管, org, 项目id, 叫))?.能录).toBe(true);
    expect((await 读赢单汇率(prisma, 销售, org, 项目id, 叫))?.能录).toBe(false);
    expect((await 读赢单汇率(prisma, 销管, org, 项目id, 叫))?.能录).toBe(false);
    await 开财务(false);
    expect(await 读赢单汇率(prisma, 财务, org, 项目id, 叫)).toBeUndefined();
  });
  it("空跑：只数不写；探汇率时数能取到 / 取不到", async () => {
    const 前 = await prisma.entProjectFx.count();
    const 只数 = await 空跑赢单汇率(prisma);
    expect(只数).toMatchObject({ 外币单: 1, 没有赢单日: 1 });
    await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 销售.id, fromPhase: "商机", fromNode: "谈判审核", toPhase: "订单", toNode: "生产备货", at: 此刻() } });
    const 探 = await 空跑赢单汇率(prisma, async (c) => c === "USD");
    expect(探).toMatchObject({ 外币单: 1, 没有赢单日: 0, 按币种: { USD: { 单数: 1, 能取到: 1, 取不到: 0 }, JPY: { 单数: 1, 能取到: 0, 取不到: 1 } } });
    expect(await prisma.entProjectFx.count()).toBe(前);
  });
});
