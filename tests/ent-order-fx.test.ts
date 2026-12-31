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
import { 北京日, 北京日期, 北京时刻, 无节假日的周五 } from "./helpers/beijing-date";
import { 节假日表 } from "@/lib/enterprise/cn-workday";
import { 登记赢单汇率, 补取赢单汇率, 录赢单汇率, 重取赢单汇率, 解锁赢单汇率, 读赢单汇率 } from "@/packs/finance/lib/order-fx-db";
import { 折人民币格of, 规整赢单汇率, 赢单汇率说明, 汇率没录话, 取不到话 } from "@/packs/finance/lib/order-fx";
import { 填结算, 确认结算, 撤销确认结算 } from "@/packs/finance/lib/settle-write";
import { 空跑赢单汇率 } from "@/packs/finance/lib/order-fx-dryrun";

const add = (day: string, n: number): string => 北京日(new Date(北京时刻(day).getTime() + n * 86400000));
const FRI = 无节假日的周五(北京日期(-6));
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
const 带 = { 原因: "测试原因", 确认差大: true };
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
  it("进订单那天法定放假（周一到周五）：补取用节前最近的报价日", async () => {
    await 开财务(true);
    const 年 = Math.max(...Object.keys(节假日表).map(Number));
    let 假 = 节假日表[年].放假.find(([, , 名]) => 名 === "春节")![0];
    const 节前 = add(假, -((new Date(`${假}T00:00:00Z`).getUTCDay() + 2) % 7 || 7)); // 放假头一天之前最近的周五
    while ([0, 6].includes(new Date(`${假}T00:00:00Z`).getUTCDay())) 假 = add(假, 1);
    await 进订单(北京时刻(`${假} 10:00`));
    const 节前样本 = { ...usd, records: [{ date: 节前, values: ["7.0000"] }] };
    await 补取赢单汇率(项目id, { ...deps(server(节前样本)), now: () => 北京时刻(`${假} 12:00`) });
    const u = await prisma.entProjectFx.findUniqueOrThrow({ where: { projectId_currency: { projectId: 项目id, currency: "USD" } } });
    expect(u).toMatchObject({ day: 假, rateDay: 节前, rate: 7, source: "auto" });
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
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.77, 此刻(), 带))).toMatchObject({ ok: true });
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
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7, 此刻(), 带))).toMatchObject({ ok: false });
  });
});

describe("三、录并锁定", () => {
  beforeEach(async () => { await 开财务(true); await 进订单(); });
  it("财务录：存率、来源财务录、确认人时刻、写操作日志；已锁再录拒", async () => {
    const r = await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.2, 此刻(), { 原因: "合同约定" }));
    expect(r).toMatchObject({ ok: true, rate: 7.2 });
    expect(await prisma.entProjectFx.findUniqueOrThrow({ where: { projectId_currency: { projectId: 项目id, currency: "USD" } } })).toMatchObject({ rate: 7.2, source: "manual", confirmedById: 财务.id });
    expect(await prisma.auditLog.count({ where: { action: "order-fx-confirm" } })).toBe(1);
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.3, 此刻(), 带))).toMatchObject({ ok: false });
    expect(await 以(管, () => 录赢单汇率(管, 项目id, "USD", 7.3))).toMatchObject({ ok: false }); // 结算没确认可直改，但没写原因
    expect(await prisma.entProjectFx.findFirstOrThrow({ where: { projectId: 项目id, currency: "USD" } })).toMatchObject({ rate: 7.2, manualReason: "合同约定" });
  });
  it("系统管理员能录；销售、销售管理、外人直接调也拦", async () => {
    for (const u of [销售, 销管, 外人]) expect(await 以(u, () => 录赢单汇率(u, 项目id, "JPY", 0.05, 此刻(), 带))).toMatchObject({ ok: false });
    expect(await 以(管, () => 录赢单汇率(管, 项目id, "JPY", 0.05, 此刻(), 带))).toMatchObject({ ok: true });
    expect(await prisma.entProjectFx.count({ where: { confirmedAt: { not: null } } })).toBe(1);
  });
  it("录的值不合法拒；没有的币种拒", async () => {
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 0, 此刻(), 带))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "EUR", 7, 此刻(), 带))).toMatchObject({ ok: false });
  });
  it("重取：财务能点、销售拦；撤销结算确认走的解锁让它能再录", async () => {
    expect(await 以(销售, () => 重取赢单汇率(销售, 项目id, deps(server(usd))))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 重取赢单汇率(财务, 项目id, deps(server(usd))))).toMatchObject({ ok: true });
    await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.2, 此刻(), 带));
    expect(await prisma.$transaction((tx) => 解锁赢单汇率(tx, 项目id))).toBe(1);
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.3, 此刻(), 带))).toMatchObject({ ok: true, rate: 7.3 });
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

const 看 = (rate: number | null, day: string) => ({ rate, day });
const 读 = async (u: 人 = 财务) => (await 读赢单汇率(prisma, u, await 读组织于(prisma), 项目id, (id) => id));
const 币们 = async () => ((await 读())?.行 ?? []).map((r) => r.currency);
const 记进订单 = (at: Date = 此刻()) => prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 销售.id, fromPhase: "商机", fromNode: "谈判审核", toPhase: "订单", toNode: "生产备货", at } });

describe("五、读的时候现算（203 第 1 条）", () => {
  beforeEach(async () => { await 开财务(true); });
  it("没有任何行的老单：读出两行「没录」，读不写库", async () => {
    expect(await prisma.entProjectFx.count()).toBe(0);
    expect((await 读())?.行.map((r) => [r.currency, r.rate])).toEqual([["JPY", null], ["USD", null]]);
    expect(await prisma.entProjectFx.count()).toBe(0);
  });
  it("合同人民币、进订单后填美元结算：美元那行读得出来", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { contractCurrency: "CNY", settleCurrency: null, settleAmount: null } });
    await 进订单();
    expect(await 币们()).toEqual([]);
    await prisma.project.update({ where: { id: 项目id }, data: { settleCurrency: "USD", settleAmount: 100 } });
    expect(await 币们()).toEqual(["USD"]);
  });
  it("合同美元、结算日元；改币种后旧币种不显示、不催", async () => {
    await 进订单();
    expect(await 币们()).toEqual(["JPY", "USD"]);
    await prisma.project.update({ where: { id: 项目id }, data: { settleCurrency: "EUR" } });
    expect(await 币们()).toEqual(["EUR", "USD"]);
  });
  it("合同没标币种：退到项目币种；有效合同行的外币也算", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { currency: "USD", contractCurrency: null, settleCurrency: null } });
    expect(await 币们()).toEqual(["USD"]);
    await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 5, currency: "GBP", status: "生效", createdById: 销售.id } });
    expect(await 币们()).toEqual(["GBP", "USD"]);
  });
  it("录 / 重取时没有行就补建，日期取最近一次进订单的记录，不拿今天顶", async () => {
    await 记进订单(北京时刻(`${add(FRI, -2)} 10:00`));
    expect(await 以(财务, () => 重取赢单汇率(财务, 项目id, deps(server(usd))))).toMatchObject({ ok: true });
    expect((await 行们()).map((r) => r.day)).toEqual([add(FRI, -2), add(FRI, -2)]);
    await prisma.entProjectFx.deleteMany({});
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.1, 此刻(), { 原因: "合同约定" }))).toMatchObject({ ok: true });
    expect(await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } })).toMatchObject({ day: add(FRI, -2), source: "manual" });
  });
  it("查不到进订单记录：重取回「不知道哪天进的订单」，只许手录", async () => {
    const 取 = await 以(财务, () => 重取赢单汇率(财务, 项目id, deps(server(usd))));
    expect(取).toMatchObject({ ok: false, error: "不知道哪天进的订单，请手动录" });
    expect((await 读())?.行.every((r) => r.day === "")).toBe(true);
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.1, 此刻(), { 原因: "线下确认" }))).toMatchObject({ ok: true });
  });
  it("手录必填原因；只确认自动取到的不用；差 20% 以上先问；看到的对不上请刷新", async () => {
    await 记进订单();
    await 进订单();
    await 补取赢单汇率(项目id, deps(server(usd)));
    const 自动 = val(usd, FRI);
    const u = await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } });
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 自动 * 1.1))).toMatchObject({ ok: false, error: "手录或改动汇率要写原因" });
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 自动 * 1.5, 此刻(), { 原因: "x" }))).toMatchObject({ ok: false, 需确认差大: true, error: "和当天中间价差得多，确认就用这个？" });
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 自动, 此刻(), { 看到: 看(自动 + 1, FRI) }))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 自动, 此刻(), { 看到: 看(u.rate, u.day) }))).toMatchObject({ ok: true });
    expect(await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } })).toMatchObject({ source: "auto", manualReason: null });
  });
  it("锁定后结算没确认：系统管理员可直接改（原因必填、日志记改前改后）；财务不行；结算已确认的照旧先撤销", async () => {
    await 进订单();
    await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.2, 此刻(), { 原因: "合同约定" }));
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.5, 此刻(), 带))).toMatchObject({ ok: false });
    expect(await 以(管, () => 录赢单汇率(管, 项目id, "USD", 7.5, 此刻(), { 确认差大: true }))).toMatchObject({ ok: false });
    expect((await 读(管))?.能改锁定).toBe(true);
    expect((await 读(财务))?.能改锁定).toBe(false);
    expect(await 以(管, () => 录赢单汇率(管, 项目id, "USD", 7.5, 此刻(), { 原因: "录错了", 确认差大: true }))).toMatchObject({ ok: true, rate: 7.5 });
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { action: "order-fx-override" } });
    expect(JSON.parse(日志.detail ?? "{}")).toMatchObject({ 改前: { rate: 7.2 }, 改后: { rate: 7.5 }, 原因: "录错了" });
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "已确认", settleConfirmedAt: 此刻() } });
    expect((await 读(管))?.能改锁定).toBe(false);
    expect(await 以(管, () => 录赢单汇率(管, 项目id, "USD", 7.6, 此刻(), { 原因: "再改", 确认差大: true }))).toMatchObject({ ok: false });
    await prisma.entCommission.create({ data: { projectId: 项目id, fixedAt: new Date(此刻().getTime() - 86400000) } });
    expect((await 读(管))?.能改锁定).toBe(true);
  });
  it("补取只带当天日期条件：日期换了的行不被旧结果盖", async () => {
    await 进订单();
    const 行 = await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } });
    const f = vi.fn(async (url: string | URL | Request) => {
      await prisma.entProjectFx.update({ where: { id: 行.id }, data: { day: add(FRI, 3) } });
      return server(usd)(url);
    });
    await 补取赢单汇率(项目id, deps(f));
    expect(await prisma.entProjectFx.findUniqueOrThrow({ where: { id: 行.id } })).toMatchObject({ rate: null });
  });
});

describe("六、外币结算没汇率要拦（203 第 5 条）+ 解锁两个开关", () => {
  const 填 = (u: 人, 币: string, 汇率?: { rate?: unknown; reason?: unknown }, f?: unknown) => 以(u, () => 填结算({ ...u, name: u.name }, 项目id, { 结算金额: 100, 币种: 币, ...(汇率 ? { 汇率 } : {}) }, 此刻(), { now: 此刻, fetchImpl: (f ?? 挂了()) as typeof fetch, cache: undefined }));
  beforeEach(async () => { await prisma.project.update({ where: { id: 项目id }, data: { settleCurrency: null, settleAmount: null, settleStatus: null } }); await 记进订单(); });
  it("开着：取不到就拒；同表带汇率 + 原因一次成功；取到了直接过", async () => {
    await 开财务(true);
    expect(await 填(财务, "USD")).toMatchObject({ ok: false, error: "汇率未取到，请稍后重试，或在这里手动录汇率和原因" });
    expect(await 填(财务, "USD", { rate: 7.1 })).toMatchObject({ ok: false });
    expect(await 填(财务, "USD", { rate: 7.1, reason: "银行牌价" })).toMatchObject({ ok: true });
    expect(await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } })).toMatchObject({ rate: 7.1, source: "manual", manualReason: "银行牌价", confirmedAt: null });
    await prisma.entProjectFx.deleteMany({});
    expect(await 填(财务, "USD", undefined, server(usd))).toMatchObject({ ok: true });
    expect(await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } })).toMatchObject({ source: "auto", rate: val(usd, FRI) });
  });
  it("取汇率那几秒里订单退回又重进、换了日子：旧日子的率不落，重试按新日子取", async () => {
    await 开财务(true);
    const 新日 = add(FRI, -1), 真 = server(usd);
    await prisma.entProjectFx.deleteMany({});
    await prisma.entProjectFx.create({ data: { projectId: 项目id, currency: "USD", day: FRI } });
    const 途中换日 = vi.fn(async (u: string | URL | Request) => { await 以谁的身份(管.id, () => 进订单(new Date(此刻().getTime() - 86400000))); return 真(u); });
    expect(await 填(财务, "USD", undefined, 途中换日)).toMatchObject({ ok: false, error: "汇率未取到，请稍后重试，或在这里手动录汇率和原因" });
    expect(await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } })).toMatchObject({ rate: null, day: 新日 });
    expect(await 填(财务, "USD", undefined, 真)).toMatchObject({ ok: true });
    expect(await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } })).toMatchObject({ rate: val(usd, 新日), day: 新日 });
  });
  it("确认结算：没率照拒（老数据）；人民币不拦", async () => {
    await 开财务(true);
    await prisma.project.update({ where: { id: 项目id }, data: { settleCurrency: "USD", settleAmount: 100, settleStatus: "待确认" } });
    expect(await 以(财务, () => 确认结算({ ...财务, name: 财务.name }, 项目id, { 结算金额: 100, 币种: "USD", 底价: null }))).toMatchObject({ ok: false, error: "汇率未取到，请稍后重试，或在这里手动录汇率和原因" });
    await prisma.project.update({ where: { id: 项目id }, data: { settleCurrency: "CNY" } });
    expect(await 以(财务, () => 确认结算({ ...财务, name: 财务.name }, 项目id, { 结算金额: 100, 币种: "CNY", 底价: null }))).toMatchObject({ ok: true });
  });
  it("任一开关关着零变化：不拦、不取、不写行", async () => {
    for (const [a, b] of [[true, false], [false, true]] as const) {
      await 写能力开关("finance-mgmt", a); await 写能力开关("payment-fx", b);
      const f = server(usd);
      expect(await 填(管, "USD", undefined, f)).toMatchObject({ ok: a }); // 财务管理关着本来就不能填结算（线上原样）；只关汇率 = 照填、不拦
      expect(f).not.toHaveBeenCalled();
      expect(await prisma.entProjectFx.count()).toBe(0);
    }
  });
  it("撤销结算确认的解锁：两个开关分别单关各一条，都不动锁", async () => {
    await 开财务(true);
    await prisma.project.update({ where: { id: 项目id }, data: { settleCurrency: "USD", settleAmount: 100, settleStatus: "已确认", settleConfirmedAt: 此刻() } });
    for (const [a, b] of [[true, false], [false, true]] as const) {
      await prisma.entProjectFx.deleteMany({});
      await prisma.entProjectFx.create({ data: { projectId: 项目id, currency: "USD", day: FRI, rate: 7, confirmedAt: 此刻(), confirmedById: 财务.id } });
      await 写能力开关("finance-mgmt", a); await 写能力开关("payment-fx", b);
      expect(await prisma.$transaction((tx) => 解锁赢单汇率(tx, 项目id))).toBe(0);
      expect((await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } })).confirmedAt).not.toBeNull();
    }
    await 开财务(true);
    expect(await 以(管, () => 撤销确认结算({ ...管, name: 管.name }, 项目id, "原因", 此刻().getTime(), 此刻()))).toMatchObject({ ok: true });
    expect((await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } })).confirmedAt).toBeNull();
  });
});

describe("七、216 二次审后修", () => {
  const 填 = (u: 人, 币: string, 汇率?: { rate?: unknown; reason?: unknown }, f?: unknown) => 以(u, () => 填结算({ ...u, name: u.name }, 项目id, { 结算金额: 100, 币种: 币, ...(汇率 ? { 汇率 } : {}) }, 此刻(), { now: 此刻, fetchImpl: (f ?? 挂了()) as typeof fetch, cache: undefined }));
  beforeEach(async () => { await prisma.project.update({ where: { id: 项目id }, data: { settleCurrency: null, settleAmount: null, settleStatus: null, contractCurrency: "CNY" } }); await 开财务(true); });
  it("1 服务端拒时都带「要手录汇率」标记：没取到 / 不知哪天 / 缺原因 / 原因太长 / 汇率不合法；a 没进订单记录也能手录一次成功", async () => {
    await 记进订单();
    for (const 汇率 of [undefined, { rate: 7.1 }, { rate: 7.1, reason: "x".repeat(201) }, { rate: 0, reason: "r" }]) expect(await 填(财务, "USD", 汇率)).toMatchObject({ ok: false, 需手录汇率: true });
    await prisma.projectNodeLog.deleteMany({});
    expect(await 填(财务, "USD")).toMatchObject({ ok: false, 需手录汇率: true });
    expect(await 填(财务, "USD", { rate: 7.1, reason: "银行牌价" })).toMatchObject({ ok: true });
  });
  it("4 确认结算同事务锁住结算币种那行（人、时刻照写）；撤销解锁；开关关着不锁", async () => {
    await 记进订单();
    await 填(财务, "USD", { rate: 7.1, reason: "银行牌价" });
    expect(await 以(财务, () => 确认结算({ ...财务, name: 财务.name }, 项目id, { 结算金额: 100, 币种: "USD", 底价: null }, 此刻()))).toMatchObject({ ok: true });
    expect(await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } })).toMatchObject({ confirmedById: 财务.id, confirmedAt: 此刻() });
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.3, 此刻(), 带))).toMatchObject({ ok: false });
    await 以(管, () => 撤销确认结算({ ...管, name: 管.name }, 项目id, "原因", 此刻().getTime(), 此刻()));
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7.3, 此刻(), 带))).toMatchObject({ ok: true });
    await 以(管, () => 撤销确认结算({ ...管, name: 管.name }, 项目id, "原因", 0, 此刻()));
    await prisma.entProjectFx.updateMany({ data: { confirmedAt: null, confirmedById: null } });
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "待确认" } });
    await 写能力开关("payment-fx", false);
    await 以(财务, () => 确认结算({ ...财务, name: 财务.name }, 项目id, { 结算金额: 100, 币种: "USD", 底价: null }, 此刻()));
    expect((await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } })).confirmedAt).toBeNull();
  });
  it("5 差 20% 以上仍确认：日志里记一项", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { settleCurrency: "USD" } });
    await 记进订单(); await 补取赢单汇率(项目id, deps(server(usd)));
    const 自动 = val(usd, FRI);
    await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 自动 * 2, 此刻(), { 原因: "合同约定", 确认差大: true }));
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { action: "order-fx-confirm", entityId: 项目id } });
    expect(JSON.parse(日志.detail ?? "{}").差大仍确认).toBe(true);
  });
  it("6 重取：没有没录的就不报「还没公布」（后台刚取到）", async () => {
    await 记进订单();
    await prisma.project.update({ where: { id: 项目id }, data: { settleCurrency: "USD" } });
    await 补取赢单汇率(项目id, deps(server(usd)));
    expect(await 以(财务, () => 重取赢单汇率(财务, 项目id, deps(挂了())))).toMatchObject({ ok: true, 取到: true });
  });
  it("7 同表手录了、这次又自动取到：用手录的，话里说当天中间价", async () => {
    await 记进订单();
    const r = await 填(财务, "USD", { rate: 7.1, reason: "银行牌价" }, server(usd));
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } })).toMatchObject({ rate: 7.1, source: "manual" });
    expect((r as { 汇率话?: string }).汇率话).toContain(String(val(usd, FRI)));
  });
});

describe("八、重取没取到：按原因说话（1218A T-0508 ①，假网络回包）", () => {
  const 重取 = (f: unknown) => 以(财务, () => 重取赢单汇率(财务, 项目id, deps(f)));
  beforeEach(async () => { await prisma.project.update({ where: { id: 项目id }, data: { settleCurrency: "USD" } }); await 开财务(true); });
  it("外网不通 / 超时：回 network，不说「还没公布」", async () => {
    await 记进订单();
    expect(await 重取(挂了())).toMatchObject({ ok: true, 取到: false, 没取到原因: "network" });
    expect(await prisma.entProjectFx.count({ where: { rate: { not: null } } })).toBe(0);
  });
  it("来源回 500：network；回的不是 JSON / 格式变了：bad_format", async () => {
    await 记进订单();
    expect(await 重取(vi.fn(async () => new Response("oops", { status: 503 })))).toMatchObject({ 取到: false, 没取到原因: "network" });
    expect(await 重取(vi.fn(async () => new Response("<html>", { status: 200 })))).toMatchObject({ 取到: false, 没取到原因: "bad_format" });
    expect(await 重取(vi.fn(async () => new Response(JSON.stringify({ head: { rep_code: "500" } }), { status: 200 })))).toMatchObject({ 取到: false, 没取到原因: "bad_format" });
  });
  it("赢单日是今天（工作日）、中间价还没公布：not_yet，不拿前一天冒充", async () => {
    await 记进订单();
    const 没当天 = mk({ ...(usdRaw as Raw), records: (usdRaw as Raw).records.filter((r) => r.off !== 0) });
    expect(await 重取(server(没当天))).toMatchObject({ 取到: false, 没取到原因: "not_yet" });
    expect(await prisma.entProjectFx.count({ where: { rate: { not: null } } })).toBe(0);
  });
  it("赢单日是周末（当天没有中间价）：往前取最近一个公布日，行上写明取的是哪天", async () => {
    await 记进订单(北京时刻(`${add(FRI, -5)} 10:00`));
    expect(await 重取(server(usd))).toMatchObject({ ok: true, 取到: true });
    const u = await prisma.entProjectFx.findFirstOrThrow({ where: { currency: "USD" } });
    expect(u).toMatchObject({ day: add(FRI, -5), rateDay: add(FRI, -7), rate: val(usd, add(FRI, -7)) });
  });
  it("取到了就不带原因", async () => {
    await 记进订单();
    const r = await 重取(server(usd));
    expect(r).toMatchObject({ ok: true, 取到: true });
    expect("没取到原因" in r).toBe(false);
  });
  it("话：每个原因一句、互不相同；不给原因 = 原来那句；回款写「手填」", () => {
    const 因们 = ["not_yet", "network", "timeout", "bad_format", "unsupported_currency", "no_quote_in_window", "out_of_range", "bad_input"];
    expect(new Set(因们.filter((x) => x !== "timeout").map((x) => 取不到话(x))).size).toBe(因们.length - 1);
    expect(取不到话(undefined)).toBe("这个日期的汇率还没公布，晚点再取，或者直接录");
    expect(取不到话("not_yet", "手填")).toBe("这个日期的汇率还没公布，晚点再取，或者手填");
    expect(取不到话("network")).toContain("连不上汇率来源");
    expect(取不到话("timeout")).toBe(取不到话("network"));
    expect(取不到话("network")).not.toContain("还没公布");
  });
});
