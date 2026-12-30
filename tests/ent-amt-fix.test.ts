/**
 * 金额第二刀 整审必改一次修完（1214A amtFix）。每条一个用例，调页面 / 动作真正调用的那个函数，不另写一份取数来比：
 *   1 回款汇率自己的开关（payment-fx，随财务管理、显式 true 才开）：关着不取、不存、不显示、报表不折算
 *   2 3 结算卡可开票金额 / 开票%、提成卡预估读合同合计（真调 读项目详情，对拍开票页）
 *   4 客户页订单金额读合同合计（真调 客户页项目列表）
 *   5 AI 钱列清空名单：行上新加的金额类字段必须进名单（源码守卫）+ AI 已开票金额取项目币种（7）
 *   6 撤回导入：有合同的项目拦
 *   8 有有效发票的订单不能再手改可开票金额
 *   9 没汇率的外币回款不能确认；关着凭证时系统管理员仍能撤销确认（建议 a）
 *   b 外币回款先冲同币种的合同；e 重取汇率
 * 测试数据都是编的；时间用注入的固定毫秒数，不依赖今天的日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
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
import { 读开票页 } from "@/packs/finance/lib/invoice-list";
import { 记回款, 列回款 } from "@/packs/finance/lib/payment-db";
import { 重取回款汇率 } from "@/packs/finance/lib/payment-fx-db";
import { 回款汇率开着 } from "@/lib/project/payment-fx-switch";
import { 确认回款, 撤销回款确认, 换已开票合计 } from "@/packs/finance/lib/proof-db";
import { 改可开票金额 } from "@/packs/finance/lib/invoice-adjust";
import { 项目挂件 } from "@/lib/enterprise-import/project-target";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { 算回款 } from "@/lib/project/review-extras";
import { 回款 as 层回款 } from "@/lib/review/metrics";
import { 客户页项目列表 } from "@/app/(app)/customers/[id]/project-zone";
import { 北京日, 北京日期, 北京时刻 } from "./helpers/beijing-date";
import usdRaw from "./fixtures/fx/usd.json";

const { 读项目详情 } = await import("@/app/(app)/projects/[id]/load");

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人;
const T0 = 1_900_000_000_000;
const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
/** 项目详情 props 的类型只列了界面用到的几格；这里按字段名读（读项目详情真返回的那个对象） */
type 宽 = { 结算?: { 可开票金额: number | null; 开票比: number | null }; 提成?: { 成交金额: number | null } | null; 成交钱?: { contractAmount: number | null } };
const props = (详: { props: unknown }): 宽 => (详.props as { p: 宽 }).p;
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开关们 = async (v: { 财务管理?: boolean; 多合同?: boolean; 去勾选?: boolean; 凭证?: boolean; 回款汇率?: boolean }) => {
  await 写能力开关("finance-mgmt", v.财务管理 ?? false);
  await 写能力开关("multi-contract", v.多合同 ?? false);
  await 写能力开关("invoice-by-amount", v.去勾选 ?? false);
  await 写能力开关("finance-proof", v.凭证 ?? false);
  await 写能力开关("payment-fx", v.回款汇率 ?? false);
  invalidateSettingsCache();
};
let 序 = 0;
const 造项目 = async (data: Record<string, unknown> = {}) => {
  序++;
  const c = await prisma.customer.create({ data: { name: `编造客户${序}`, phone: `139${String(序).padStart(8, "0")}`, salesOwnerId: 销售.id } });
  const p = await prisma.project.create({ data: { name: `编造订单${序}`, customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 1000, contractCurrency: "CNY", ...data } });
  return { id: p.id, customerId: c.id };
};
const 合同行 = (projectId: string, amount: number, currency = "CNY", kind = "主合同") => prisma.entProjectContract.create({ data: { projectId, kind, amount, currency, status: "生效", createdById: 管.id } });
const 发票 = (projectId: string, amount: number, currency = "CNY") => prisma.entProjectInvoice.create({ data: { projectId, amount, currency, invoiceDate: new Date(T0), createdById: 财务.id } });
// 汇率服务器沿用 ent-payment-fx 的样本（相对「最近一个周五」的天数还原日期，不依赖真实今天的日历日）
const add = (day: string, n: number): string => 北京日(new Date(北京时刻(day).getTime() + n * 86400000));
let FRI = 北京日期(-6);
while (new Date(北京时刻(FRI).getTime() + 8 * 3600000).getUTCDay() !== 5) FRI = add(FRI, -1);
type Raw = { pair: string; records: { off: number; values: string[] }[] };
const 样本 = { head: { rep_code: "200" }, data: { searchlist: [(usdRaw as Raw).pair] }, records: (usdRaw as Raw).records.map((x) => ({ date: add(FRI, x.off), values: x.values })) };
const 美元汇率 = () => vi.fn(async (url: string | URL | Request) => {
  const u = new URL(String(url));
  const s0 = u.searchParams.get("startDate")!;
  const e0 = u.searchParams.get("endDate")!;
  return new Response(JSON.stringify({ ...样本, records: 样本.records.filter((r) => r.date >= s0 && r.date <= e0) }), { status: 200 });
});
const 现在 = (): Date => 北京时刻(`${add(FRI, 10)} 12:00`);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序 = 0;
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); vi.unstubAllGlobals(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

// M-金额-08
describe("1 回款汇率自己的开关", () => {
  it("财务管理开、回款汇率没开：不取、不存、列回款没有汇率字段、复盘不折算；开了才取", async () => {
    await 开关们({ 财务管理: true });
    expect(回款汇率开着()).toBe(false);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(现在());
    const { id } = await 造项目();
    const f = 美元汇率();
    vi.stubGlobal("fetch", f);
    const r = await 以(销售, () => 记回款(销售, id, { paidAt: FRI, currency: "USD", amount: 100 }));
    expect(r.ok).toBe(true);
    expect(f).not.toHaveBeenCalled();
    expect(await prisma.entFxRate.count()).toBe(0);
    const 们 = await 以(销售, () => 列回款(id));
    expect(Object.keys(们[0]).filter((k) => k.startsWith("fx"))).toEqual([]);
    const 复 = await 以(管, () => 复盘概况of(undefined, 管, "CNY"));
    expect(复.概况.回款折算).toBeUndefined();
    // 打开回款汇率：取、存、显示
    await 开关们({ 财务管理: true, 回款汇率: true });
    expect(回款汇率开着()).toBe(true);
    const r2 = await 以(销售, () => 记回款(销售, id, { paidAt: FRI, currency: "USD", amount: 101 })); // 金额不同：同天同额会先问一次（T-1215）
    expect(r2.ok).toBe(true);
    expect(f).toHaveBeenCalled();
    expect((await 以(销售, () => 列回款(id))).every((x) => x.fxRate !== undefined)).toBe(true);
    // 财务管理关着：回款汇率再开也不生效
    await 开关们({ 回款汇率: true });
    expect(回款汇率开着()).toBe(false);
  });
});

describe("2 3 4 页面真调用的函数读合同合计", () => {
  it("结算卡可开票金额 / 开票%、提成卡成交金额 = 开票页同一个数（项目格 1000 + 补充协议 500 = 1500）", async () => {
    await 开关们({ 财务管理: true, 多合同: true });
    const { id } = await 造项目({ contractAmount: 1000, invoicedAmount: 300 });
    await 合同行(id, 1000); await 合同行(id, 500, "CNY", "补充协议");
    const 页 = await 以(财务, () => 读开票页(财务, { pageSize: 100 }));
    if (!页.ok) throw new Error("应放行");
    expect(页.行[0].可开票金额).toBe(1500);
    const 详 = await 以(管, () => 读项目详情({ ...管 } as never, id));
    if (详.种 !== "有") throw new Error("应有");
    expect(props(详).结算?.可开票金额).toBe(页.行[0].可开票金额);
    expect(props(详).结算?.开票比).toBe(页.行[0].开票?.开票比 ?? 20);
    expect(props(详).提成?.成交金额).toBe(1500);
    expect(props(详).成交钱?.contractAmount).toBe(1500);
  });
  // M-金额-07
  it("多合同关着：结算卡、提成卡仍取项目那一格（和线上一样）", async () => {
    await 开关们({ 财务管理: true });
    const { id } = await 造项目({ contractAmount: 1000 });
    await 合同行(id, 1000); await 合同行(id, 500, "CNY", "补充协议");
    const 详 = await 以(管, () => 读项目详情({ ...管 } as never, id));
    if (详.种 !== "有") throw new Error("应有");
    expect(props(详).结算?.可开票金额).toBe(1000);
    expect(props(详).提成?.成交金额).toBe(1000);
  });
  it("客户页订单金额（客户页项目列表）读合同合计；关着取项目格", async () => {
    await 开关们({ 财务管理: true, 多合同: true });
    const { id, customerId } = await 造项目({ contractAmount: 1000 });
    await 合同行(id, 1000); await 合同行(id, 500, "CNY", "补充协议");
    expect((await 以(管, () => 客户页项目列表({ ...管 } as never, customerId)))[0].contractAmount).toBe(1500);
    await 开关们({ 财务管理: true });
    expect((await 以(管, () => 客户页项目列表({ ...管 } as never, customerId)))[0].contractAmount).toBe(1000);
  });
});

describe("5 7 首页 AI", () => {
  it("守卫：AI 往项目行上新加的金额类字段（行里 r[\"…\"] = …）必须进 创建人钱列", () => {
    const 源 = fs.readFileSync(path.resolve(__dirname, "../src/lib/agent/tools.ts"), "utf8");
    const 名单 = 源.match(/const 创建人钱列 = new Set\(\[([^\]]*)\]\)/)![1];
    const 加的 = [...源.matchAll(/\br\["([^"]+)"\]\s*=/g)].map((m) => m[1]);
    const 证 = fs.readFileSync(path.resolve(__dirname, "../src/packs/finance/lib/proof-db.ts"), "utf8");
    加的.push(...[...证.matchAll(/\br\["([^"]+)"\]\s*=/g)].map((m) => m[1]));
    // 换已开票合计 在 proof-invoice-sum.ts（proof-db.ts 只转出口）
    const 合 = fs.readFileSync(path.resolve(__dirname, "../src/packs/finance/lib/proof-invoice-sum.ts"), "utf8");
    加的.push(...[...合.matchAll(/\br\["([^"]+)"\]\s*=/g)].map((m) => m[1]));
    // 免：金额说明 = 一句文字提示（不带数）；订单金额 / 订单币种 / 金额来源 只在「不是只读创建人的行」里才写（tools.ts 写入处自己判 遮们），不会出现在要清的行里
    const 免 = new Set(["金额说明", "订单金额", "订单币种", "金额来源"]);
    const 钱类 = 加的.filter((n) => /金额|币种|开票|合同|回款|提成|费/.test(n) && !免.has(n));
    expect(钱类.length).toBeGreaterThan(1);
    for (const n of 钱类) expect(名单, `${n} 没进 创建人钱列`).toContain(`"${n}"`);
  });
  it("已开票金额取项目币种（和开票页同一个数），别的币种另列", async () => {
    await 开关们({ 财务管理: true, 去勾选: true, 凭证: true });
    const { id } = await 造项目({ contractAmount: 1000, contractCurrency: "CNY" });
    await 发票(id, 100); await 发票(id, 500, "USD");
    const 行: Record<string, unknown>[] = [{ id, invoicedAmount: null }];
    await 换已开票合计(行);
    expect(行[0].invoicedAmount).toBe(100);
    expect(行[0]["已开票其他币种"]).toEqual([{ 币种: "USD", 数: 500 }]);
  });
});

describe("6 撤回导入", () => {
  it("项目下录过合同的拦下并说明", async () => {
    await 开关们({ 财务管理: true, 多合同: true });
    const { id } = await 造项目();
    await 合同行(id, 1000);
    const 判 = await prisma.$transaction(async (tx) => 项目挂件(tx as never, id, "batch-x"));
    expect(判).toMatch(/合同/);
  });
});

describe("8 手改可开票金额", () => {
  it("有有效发票的订单不能再手改；留痕按合同合计", async () => {
    await 开关们({ 财务管理: true, 去勾选: true, 凭证: true, 多合同: true });
    const { id } = await 造项目({ contractAmount: 1000 });
    await 合同行(id, 1000); await 合同行(id, 500, "CNY", "补充协议");
    const 前 = await 以(财务, () => 改可开票金额({ ...财务 }, id, 1200, "对账调整"));
    expect(前.ok).toBe(true);
    expect((await prisma.auditLog.findFirst({ where: { entityId: id, action: "invoice-amount" } }))!.summary).toContain("1,500");
    await 发票(id, 400);
    const 后 = await 以(财务, () => 改可开票金额({ ...财务 }, id, 1100, "再调"));
    expect(后).toMatchObject({ ok: false });
    expect((后 as { error: string }).error).toMatch(/发票/);
  });
});

describe("9 确认 / 撤销", () => {
  const 造回款 = async (projectId: string, 币: string, fxRate: number | null) =>
    prisma.entProjectPayment.create({ data: { projectId, paidAt: new Date(T0), currency: 币, amount: 100, userId: 销售.id, fxRate } });
  it("没汇率的外币回款不能确认（提示先补汇率）；补了汇率才能确认；人民币照常", async () => {
    await 开关们({ 财务管理: true, 去勾选: true, 凭证: true, 回款汇率: true });
    const { id } = await 造项目();
    const 无 = await 造回款(id, "USD", null);
    const r = await 以(财务, () => 确认回款({ ...财务 }, 无.id, undefined, "cash"));
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toMatch(/汇率/);
    expect((await prisma.entProjectPayment.findUnique({ where: { id: 无.id } }))!.confirmedAt).toBeNull();
    await prisma.entProjectPayment.update({ where: { id: 无.id }, data: { fxRate: 7 } });
    expect((await 以(财务, () => 确认回款({ ...财务 }, 无.id, undefined, "cash"))).ok).toBe(true);
    const 人 = await 造回款(id, "CNY", null);
    expect((await 以(财务, () => 确认回款({ ...财务 }, 人.id, undefined, "cash"))).ok).toBe(true);
  });
  it("回款汇率没开时外币回款照常能确认（和线上一样，不取汇率）", async () => {
    await 开关们({ 财务管理: true, 去勾选: true, 凭证: true });
    const { id } = await 造项目();
    const 无 = await 造回款(id, "USD", null);
    expect((await 以(财务, () => 确认回款({ ...财务 }, 无.id, undefined, "cash"))).ok).toBe(true);
  });
  it("关掉凭证开关后：已确认的回款，系统管理员仍能撤销；财务、销售不能", async () => {
    await 开关们({ 财务管理: true, 去勾选: true, 凭证: true });
    const { id } = await 造项目();
    const 回 = await 造回款(id, "CNY", null);
    expect((await 以(财务, () => 确认回款({ ...财务 }, 回.id, undefined, "cash"))).ok).toBe(true);
    await 开关们({ 财务管理: true });
    expect(await 以(财务, () => 撤销回款确认({ ...财务 }, 回.id, "x"))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 撤销回款确认({ ...销售 }, 回.id, "x"))).toMatchObject({ ok: false });
    expect(await 以(管, () => 撤销回款确认({ ...管 }, 回.id, "开关关了先解锁"))).toMatchObject({ ok: true });
    expect((await prisma.entProjectPayment.findUnique({ where: { id: 回.id } }))!.confirmedAt).toBeNull();
  });
});

describe("b 外币回款先冲同币种的合同", () => {
  const 钱 = (别币: { 币种: string; 数: number }[], pays: { currency: string; amount: number; fxRate?: number | null }[], 合同: [number, string] = [10000, "CNY"]) =>
    [{ contractAmount: 合同[0], contractCurrency: 合同[1], currency: "CNY", result: null, entPayments: pays, 别币 }];
  it("人民币 10000 + 美元 1000 两份合同，收到美元 1000（率 7.1）：人民币待回款仍 10000、已回款 7100", () => {
    const x = 钱([{ 币种: "USD", 数: 1000 }], [{ currency: "USD", amount: 1000, fxRate: 7.1 }]);
    expect(算回款(x, "CNY", true)).toMatchObject({ 已回款: 7100, 待回款: 10000, 无率笔数: 0 });
    expect(层回款(x, "CNY", true)).toEqual(算回款(x, "CNY", true));
  });
  it("项目里没有美元合同：折人民币去冲主币种", () => {
    const x = 钱([], [{ currency: "USD", amount: 1000, fxRate: 7.1 }]);
    expect(算回款(x, "CNY", true)).toMatchObject({ 已回款: 7100, 待回款: 2900 });
    expect(层回款(x, "CNY", true)).toEqual(算回款(x, "CNY", true));
  });
  it("没有汇率的外币回款不冲、数在 无率笔数", () => {
    const x = 钱([], [{ currency: "USD", amount: 1000, fxRate: null }]);
    expect(算回款(x, "CNY", true)).toMatchObject({ 已回款: 0, 待回款: 10000, 无率笔数: 1 });
  });
  it("不折算（回款汇率关着）：和改前一样", () => {
    const x = 钱([{ 币种: "USD", 数: 1000 }], [{ currency: "CNY", amount: 300 }, { currency: "USD", amount: 1000, fxRate: 7.1 }]);
    expect(算回款(x, "CNY")).toEqual({ 已回款: 300, 待回款: 9700, 外币项目: 1 });
  });
});

describe("e 重取汇率", () => {
  it("待补的未确认回款能重取（财务）；已有汇率 / 已确认 / 销售 / 开关关着都拒；取不到回 取到 false", async () => {
    await 开关们({ 财务管理: true, 回款汇率: true });
    const { id } = await 造项目();
    const 回 = await prisma.entProjectPayment.create({ data: { projectId: id, paidAt: 北京时刻(FRI), currency: "USD", amount: 100, userId: 销售.id } });
    const 取不到 = vi.fn(async () => { throw new Error("down"); });
    expect(await 以(财务, () => 重取回款汇率({ ...财务 }, 回.id, { fetchImpl: 取不到 as unknown as typeof fetch, now: 现在 }))).toMatchObject({ ok: true, 取到: false });
    expect(await 以(销售, () => 重取回款汇率({ ...销售 }, 回.id))).toMatchObject({ ok: false });
    await 开关们({ 财务管理: true });
    expect(await 以(财务, () => 重取回款汇率({ ...财务 }, 回.id))).toMatchObject({ ok: false });
  });
});

// 重取的成功路径（取到、写库、写留痕、已有汇率再点被拒）：原先红（返回 network）。
describe("e 重取汇率：成功路径（财务是只读的管理员，缓存也要写得进去）", () => {
  it("取到后写入汇率并留痕；再点被拒", async () => {
    await 开关们({ 财务管理: true, 回款汇率: true });
    const { id } = await 造项目();
    const 回 = await prisma.entProjectPayment.create({ data: { projectId: id, paidAt: 北京时刻(FRI), currency: "USD", amount: 100, userId: 销售.id } });
    const 好 = await 以(财务, () => 重取回款汇率({ ...财务 }, 回.id, { fetchImpl: 美元汇率() as unknown as typeof fetch, now: 现在 }));
    expect(好, JSON.stringify(好)).toMatchObject({ ok: true, 取到: true });
    expect((await prisma.entProjectPayment.findUnique({ where: { id: 回.id } }))!.fxRate).toBeGreaterThan(0);
    expect(await 以(财务, () => 重取回款汇率({ ...财务 }, 回.id))).toMatchObject({ ok: false });
  });
});

