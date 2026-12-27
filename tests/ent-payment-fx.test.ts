/**
 * 金额第二刀 C 单：回款按款到日汇率折人民币。
 *   一、纯计算：说明文字、折人民币合计（币种混合、没率不猜）、待补 / 已确认判断、手填校验
 *   二、取数（注入 fetch，不连真网）：节假日回退、取不到不抛、超时有上限、人民币不取
 *   三、写库：外币录入存率 / 取不到标待补不挡保存 / 人民币不取不存 / 财务手填留痕 / 已确认拒改 / 改到账日重取 / 关着对拍
 *   四、报表：已回款折算与关着对拍
 * 日期全部由样本锚点（最近一个周五）推出，时钟用假 Date，不依赖真实今天，不写日历日期。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import usdRaw from "./fixtures/fx/usd.json";
import jpyRaw from "./fixtures/fx/jpy.json";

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
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 北京日, 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { 记回款, 列回款, 改回款到账日 } from "@/lib/project/payment-db";
import { 取回款汇率, 手填回款汇率 } from "@/lib/project/payment-fx-db";
import { 汇率说明, 折人民币, 没率话, 汇率待补, 汇率已锁, 回款汇率可改, 规整手填, 已确认话, 折算口径话, 月日 } from "@/lib/project/payment-fx";
import { 算回款 } from "@/lib/project/review-extras";
import { 回款 as 层回款 } from "@/lib/review/metrics";

// ---------- 样本：相对「最近一个周五」的天数还原成日期 ----------
const add = (day: string, n: number): string => 北京日(new Date(北京时刻(day).getTime() + n * 86400000));
let FRI = 北京日期(-6);
while (new Date(北京时刻(FRI).getTime() + 8 * 3600000).getUTCDay() !== 5) FRI = add(FRI, -1);
const SAT = add(FRI, 1);
const MON = add(FRI, 3);
const THU = add(FRI, -1);
type Raw = { pair: string; records: { off: number; values: string[] }[] };
const mk = (r: Raw) => ({ head: { rep_code: "200" }, data: { searchlist: [r.pair] }, records: r.records.map((x) => ({ date: add(FRI, x.off), values: x.values })) });
const usd = mk(usdRaw as Raw);
const jpy = mk(jpyRaw as Raw);
const val = (b: ReturnType<typeof mk>, day: string): number => Number(b.records.find((r) => r.date === day)!.values[0]);
const server = (b: ReturnType<typeof mk>) =>
  vi.fn(async (url: string | URL | Request) => {
    const u = new URL(String(url));
    const s = u.searchParams.get("startDate")!;
    const e = u.searchParams.get("endDate")!;
    return new Response(JSON.stringify({ ...b, records: b.records.filter((r) => r.date >= s && r.date <= e) }), { status: 200 });
  });
const 现在 = (): Date => 北京时刻(`${add(FRI, 10)} 12:00`);

describe("一、纯计算", () => {
  const 取到 = { currency: "USD", amount: 100, fxRate: 7.1, fxRateDay: "2000-03-05", fxSource: "x", fxManual: false };
  it("说明：已取 / 手填 / 待补 / 人民币", () => {
    expect(月日("2000-03-05")).toBe("3 月 5 日");
    expect(汇率说明(取到)).toBe("按 3 月 5 日 1 美元 = 7.1 元");
    expect(汇率说明({ ...取到, fxManual: true, fxManualReason: "银行水单", fxRateDay: null })).toBe("财务手填 1 美元 = 7.1 元（银行水单）");
    expect(汇率说明({ currency: "USD", amount: 1 })).toBe("汇率待补");
    expect(汇率说明({ currency: "CNY", amount: 1 })).toBe("");
    expect(月日(null)).toBe("");
  });
  it("折人民币：币种混合、各笔自己的率；没率的不猜、单独数", () => {
    const r = 折人民币([
      { currency: "CNY", amount: 1000 },
      { currency: "USD", amount: 100, fxRate: 7 },
      { currency: "USD", amount: 100, fxRate: 6.5 },
      { currency: "JPY", amount: 10000, fxRate: 0.05 },
      { currency: "EUR", amount: 999 },
      { currency: "GBP", amount: 5, fxRate: null },
    ]);
    expect(r).toEqual({ 合计: 1000 + 700 + 650 + 500, 折了几笔: 3, 没率几笔: 2 });
    expect(没率话(2)).toBe("2 笔没有汇率，未计入折算");
    expect(没率话(0)).toBe("");
    expect(折算口径话([{ currency: "CNY", amount: 1 }])).toBe("");
    expect(折算口径话([{ currency: "USD", amount: 1 }])).toContain("款到日");
  });
  it("待补 / 已确认 / 可改", () => {
    expect(汇率待补({ currency: "USD", amount: 1 })).toBe(true);
    expect(汇率待补({ currency: "USD", amount: 1, fxRate: 7 })).toBe(false);
    expect(汇率待补({ currency: "CNY", amount: 1 })).toBe(false);
    const 锁 = { currency: "USD", amount: 1, fxRate: 7, confirmedById: "u", confirmedAt: "x" };
    expect(汇率已锁(锁)).toBe(true);
    expect(汇率已锁({ ...锁, confirmedAt: null })).toBe(false);
    expect(回款汇率可改(锁)).toEqual({ ok: false, error: 已确认话 });
    expect(回款汇率可改({ currency: "USD", amount: 1 })).toEqual({ ok: true });
    expect(回款汇率可改({ currency: "CNY", amount: 1 }).ok).toBe(false);
  });
  it("手填校验：率在区间、原因必填", () => {
    expect(规整手填(7.1, " 水单 ")).toEqual({ rate: 7.1, reason: "水单" });
    expect("error" in 规整手填(0, "x")).toBe(true);
    expect("error" in 规整手填(5000, "x")).toBe(true);
    expect("error" in 规整手填(7, "  ")).toBe(true);
    expect("error" in 规整手填("7", "x")).toBe(true);
  });
});

describe("二、取数（注入 fetch）", () => {
  const deps = (f: unknown, extra = {}) => ({ now: 现在, fetchImpl: f as typeof fetch, cache: undefined, ...extra });
  it("工作日取当天；周末 / 节假日回退到前一个有报价的日子并写明实际日", async () => {
    const f = server(usd);
    const a = await 取回款汇率("USD", FRI, deps(f));
    expect(a).toMatchObject({ ok: true, 列: { fxRate: val(usd, FRI), fxRateDay: FRI, fxManual: false } });
    const b = await 取回款汇率("USD", SAT, deps(f));
    expect(b).toMatchObject({ ok: true, 列: { fxRate: val(usd, FRI), fxRateDay: FRI } });
  });
  it("取不到（网络挂 / 返回坏格式 / 不支持的币种）：回 ok:false，不抛、不回 1", async () => {
    expect((await 取回款汇率("USD", FRI, deps(vi.fn(async () => { throw new Error("down"); })))).ok).toBe(false);
    expect((await 取回款汇率("USD", FRI, deps(vi.fn(async () => new Response("{}", { status: 200 }))))).ok).toBe(false);
    const x = await 取回款汇率("ZZZ", FRI, deps(server(usd)));
    expect(x).toMatchObject({ ok: false });
  });
  it("超时有上限：接口一直不回，到点就放弃", async () => {
    const 挂 = vi.fn((_u: unknown, init?: { signal?: AbortSignal }) => new Promise<Response>((_, rej) => init?.signal?.addEventListener("abort", () => rej(Object.assign(new Error("a"), { name: "AbortError" })))));
    const r = await 取回款汇率("USD", FRI, deps(挂, { timeoutMs: 20, attempts: 1 }));
    expect(r).toEqual({ ok: false, reason: "timeout" });
  });
  it("人民币不取", async () => {
    const f = server(usd);
    expect(await 取回款汇率("CNY", FRI, deps(f))).toMatchObject({ ok: true });
    expect(f).not.toHaveBeenCalled();
  });
});

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 销管: 人, 财务: 人, 只读: 人, 管: 人;
let 项目id = "";
const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
/** 财务管理 + 回款汇率两个开关一起设（回款汇率随财务管理，自己显式 true 才开）；on = false 是财务管理关着 */
const 开财务 = async (on: boolean) => { await 写能力开关("finance-mgmt", on); await 写能力开关("payment-fx", on); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在());
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  销管 = await 造人("sm", "测试销管", "MANAGER", "sales_mgr");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  只读 = await 造人("ro", "测试只读", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  const p = await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY" } });
  项目id = p.id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.useRealTimers(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(() => { vi.useRealTimers(); });

const 记 = (币: string, 日: string, 额 = 100) => 以(销售, () => 记回款(销售, 项目id, { paidAt: 日, currency: 币, amount: 额 }));
const 取行 = (id: string) => prisma.entProjectPayment.findUniqueOrThrow({ where: { id } });

describe("三、写库", () => {
  it("开着：外币录入按款到日存率、实际取到日、来源；周末回退", async () => {
    await 开财务(true);
    vi.stubGlobal("fetch", server(usd));
    const r = await 记("USD", SAT);
    expect(r.ok).toBe(true);
    const 行 = await 取行((r as { id: string }).id);
    expect(行).toMatchObject({ fxRate: val(usd, FRI), fxRateDay: FRI, fxSource: "chinamoney-ccpr", fxManual: false });
    expect((r as { 汇率待补?: boolean }).汇率待补).toBeUndefined();
    expect(await prisma.entFxRate.count()).toBe(1);
  });
  it("开着：取不到不挡保存，标待补；财务手填写原因、留痕；同一笔再手填覆盖", async () => {
    await 开财务(true);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    const r = await 记("USD", FRI);
    expect(r.ok).toBe(true);
    expect((r as { 汇率待补?: boolean }).汇率待补).toBe(true);
    const id = (r as { id: string }).id;
    expect((await 取行(id)).fxRate).toBeNull();
    expect(汇率待补(((await 以(销售, () => 列回款(项目id)))[0]))).toBe(true);
    expect(await 以(财务, () => 手填回款汇率(财务, id, { rate: 7.2, reason: "" }))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 手填回款汇率(财务, id, { rate: 7.2, reason: "接口没出，按银行水单" }))).toMatchObject({ ok: true, rate: 7.2 });
    expect(await 取行(id)).toMatchObject({ fxRate: 7.2, fxManual: true, fxSource: "manual", fxManualReason: "接口没出，按银行水单", fxRateDay: null });
    expect(await prisma.auditLog.count({ where: { action: "payment-fx-manual" } })).toBe(1);
  });
  it("人民币：不取不存", async () => {
    await 开财务(true);
    const f = server(usd);
    vi.stubGlobal("fetch", f);
    const r = await 记("CNY", FRI);
    expect(f).not.toHaveBeenCalled();
    expect(await 取行((r as { id: string }).id)).toMatchObject({ fxRate: null, fxRateDay: null, fxSource: null, fxManual: false });
  });
  it("关着对拍：不取、不存、列回款没有汇率字段（和改前同形）、手填拒", async () => {
    await 开财务(false);
    const f = server(usd);
    vi.stubGlobal("fetch", f);
    const r = await 记("USD", FRI);
    expect(r.ok).toBe(true);
    expect(f).not.toHaveBeenCalled();
    expect(await prisma.entFxRate.count()).toBe(0);
    const id = (r as { id: string }).id;
    expect(await 取行(id)).toMatchObject({ fxRate: null, fxSource: null });
    const 们 = await 以(销售, () => 列回款(项目id));
    expect(Object.keys(们[0]).sort()).toEqual(["amount", "createdAt", "currency", "id", "paidAt", "userId"]);
    expect(await 以(财务, () => 手填回款汇率(财务, id, { rate: 7, reason: "x" }))).toMatchObject({ ok: false });
  });
  it("手填权限：财务和系统管理员能；销售、销售管理、非财务只读管理员不能", async () => {
    await 开财务(true);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    const id = ((await 记("USD", FRI)) as { id: string }).id;
    for (const u of [销售, 销管, 只读]) {
      const x = await 以(u, () => 手填回款汇率(u, id, { rate: 7, reason: "x" }));
      expect(x, u.name).toMatchObject({ ok: false });
    }
    expect((await 取行(id)).fxRate).toBeNull();
    expect(await 以(财务, () => 手填回款汇率(财务, id, { rate: 7, reason: "x" }))).toMatchObject({ ok: true });
    expect(await 以(管, () => 手填回款汇率(管, id, { rate: 7.5, reason: "y" }))).toMatchObject({ ok: true });
  });
  it("已确认拒改：手填、改到账日都拒；确认前能改", async () => {
    await 开财务(true);
    vi.stubGlobal("fetch", server(usd));
    const id = ((await 记("USD", FRI)) as { id: string }).id;
    await prisma.entProjectPayment.update({ where: { id }, data: { confirmedById: 财务.id, confirmedAt: 现在() } });
    expect(await 以(财务, () => 手填回款汇率(财务, id, { rate: 7, reason: "x" }))).toEqual({ ok: false, error: 已确认话 });
    expect(await 以(销售, () => 改回款到账日(销售, id, THU, { now: 现在 }))).toEqual({ ok: false, error: 已确认话 });
    expect((await 取行(id)).fxRate).toBe(val(usd, FRI));
  });
  it("改到账日重取；手填过的保留手填只改日期；取不到变待补", async () => {
    await 开财务(true);
    vi.stubGlobal("fetch", server(usd));
    const id = ((await 记("USD", FRI)) as { id: string }).id;
    const r = await 以(销售, () => 改回款到账日(销售, id, THU, { now: 现在, fetchImpl: server(usd) as unknown as typeof fetch }));
    expect(r.ok).toBe(true);
    expect(await 取行(id)).toMatchObject({ fxRate: val(usd, THU), fxRateDay: THU });
    // 手填后改日期：保留手填
    await 以(财务, () => 手填回款汇率(财务, id, { rate: 7.7, reason: "水单" }));
    await 以(销售, () => 改回款到账日(销售, id, FRI, { now: 现在, fetchImpl: server(usd) as unknown as typeof fetch }));
    expect(await 取行(id)).toMatchObject({ fxRate: 7.7, fxManual: true });
    // 没手填的取不到
    const id2 = ((await 记("USD", FRI, 101)) as { id: string }).id; // 金额不同：同天同额会先问一次（T-1215）
    const bad = await 以(销售, () => 改回款到账日(销售, id2, add(FRI, -2), { now: 现在, fetchImpl: (async () => { throw new Error("down"); }) as unknown as typeof fetch }));
    expect(bad).toMatchObject({ ok: true, 汇率待补: true });
    expect((await 取行(id2)).fxRate).toBeNull(); // 周三的率还没进缓存，取不到就是待补
  });
  it("关着：改到账日拒", async () => {
    await 开财务(false);
    const id = ((await 记("USD", FRI)) as { id: string }).id;
    expect(await 以(销售, () => 改回款到账日(销售, id, THU))).toMatchObject({ ok: false });
  });
  it("列回款开着：带汇率和确认列；折人民币合计按各笔自己的率", async () => {
    await 开财务(true);
    vi.stubGlobal("fetch", server(usd));
    await 记("USD", FRI, 100);
    await 记("USD", THU, 100);
    await 记("CNY", THU, 50);
    const 们 = await 以(销售, () => 列回款(项目id));
    expect(们.every((x) => x.fxRate !== undefined)).toBe(true);
    const 折 = 折人民币(们);
    expect(折.合计).toBe(Math.round((100 * val(usd, FRI) + 100 * val(usd, THU) + 50) * 100) / 100);
    expect(折.没率几笔).toBe(0);
  });
});

describe("四、报表已回款", () => {
  const 项 = (pays: { currency: string; amount: number; fxRate?: number | null }[]) => [{ contractAmount: 1000, contractCurrency: "CNY", currency: "CNY", result: null, entPayments: pays }];
  it("不传折算 = 和改前一样（只合本位币，返回不带多余字段）；两份实现对拍", () => {
    const 钱 = 项([{ currency: "CNY", amount: 300 }, { currency: "USD", amount: 100, fxRate: 7 }]);
    expect(算回款(钱, "CNY")).toEqual({ 已回款: 300, 待回款: 700, 外币项目: 1 });
    expect(层回款(钱, "CNY")).toEqual(算回款(钱, "CNY"));
  });
  it("折算：各笔自己的率折进已回款并扣待回款；没率的不进、数在 无率笔数；两份实现一致", () => {
    const 钱 = 项([{ currency: "CNY", amount: 300 }, { currency: "USD", amount: 100, fxRate: 2 }, { currency: "JPY", amount: 5, fxRate: null }]);
    const 期 = { 已回款: 500, 待回款: 500, 外币项目: 1, 无率笔数: 1 };
    expect(算回款(钱, "CNY", true)).toEqual(期);
    expect(层回款(钱, "CNY", true)).toEqual(期);
    // 本位币不是 CNY 时不折
    expect(算回款(钱, "USD", true)).toEqual(算回款(钱, "USD"));
  });
  it("样本日元：小率不丢精度", () => {
    expect(折人民币([{ currency: "JPY", amount: 10000, fxRate: val(jpy, FRI) / 100 }]).合计).toBeGreaterThan(0);
  });
});
