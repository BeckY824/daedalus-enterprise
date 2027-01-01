/**
 * T-1056 发货申请：负责人申请 → 生产备好 → 财务放行 → 发运 → 签收；堵旁路；开通前已发货。总开关关着照旧。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
/** 插在「查完再写」中间：动作在事务外读完、进财务写段之前跑一次 */
const 写前 = vi.hoisted(() => ({ fn: null as null | (() => Promise<unknown>) }));
vi.mock("@/packs/finance/lib/board/write", async (orig) => {
  const m = await orig<typeof import("@/packs/finance/lib/board/write")>();
  const 插队 = async () => { const f = 写前.fn; 写前.fn = null; await f?.(); };
  return {
    ...m,
    按身份写: async (...a: Parameters<typeof m.按身份写>) => { await 插队(); return m.按身份写(...a); },
    按单办: async (...a: Parameters<typeof m.按单办>) => { await 插队(); return m.按单办(...a); },
  };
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
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 可标已开票键 } from "@/lib/biz-core/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/biz-core/permissions";
import { 指定人键 } from "@/lib/biz-core/finance-people-core";
import { 看全部, 系统写 } from "@/lib/team-scope";
import { 改节点 } from "@/lib/project/db"; import { 改项目 } from "@/lib/flows/edit-project";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import * as 货 from "@/packs/finance/lib/board/shipment-db";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 备货只能点话, 备货找管理员话, 没放行物流话, 没放行推进话 } from "@/packs/finance/lib/board/shipment-gate";
import { 改项目节点 } from "@/lib/biz-core/node-write";
import { 岗位发货单们 } from "@/packs/finance/lib/board/shipment-read";
import { 读组织 } from "@/lib/biz-core/org";
import { 钱 } from "@/packs/finance/lib/board/merge-money";
import { 阶段和钱拦 } from "@/lib/enterprise/project-merge";
import { 建项目, 改项目 as 导入改项目, 跳过位置格, 导入没放行话 } from "@/lib/enterprise-import/project-target";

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
const 通知 = (u: 人) => prisma.entNotice.findMany({ where: { userId: u.id } });
const 版 = async (id: string) => 内容版本(await 单(id));
const 备好 = async (id: string, u: 人 = 生产) => { const x = await 看全部(() => prisma.entShipment.findUnique({ where: { id } })); const version = x ? 内容版本(x) : ""; return 以(u, () => 货.货已备好(u, id, version, T0)); };
/** 默认带上页面看到的那一版、判不了时的确认（T-1056 修审：没付款阶段的单张同意要带确认） */
const 放行 = async (id: string, x: Record<string, unknown> = { verdict: "同意" }, u: 人 = 财务) => { const version = await 版(id); return 以(u, () => 货.放行发货(u, id, { version, confirmUnjudged: true, ...x }, T0)); };
const 批 = async (u: 人, id: string) => { const version = await 版(id); return 以(u, () => 货.批量放行(u, [{ id, version }], T0)); };
const 到待放行 = async () => { const id = await 申请好(); expect(await 备好(id)).toEqual({ ok: true }); return id; };
const 改 = (patch: Record<string, unknown>) => 以(销售, () => 改项目(销售, 项目id, patch));
/** 备货状态只归生产名单和系统管理员改（T-1756） */
const 管改 = (patch: Record<string, unknown>) => 以(管, () => 改项目(管, 项目id, patch));
const 推 = () => 以(销售, () => 改节点(销售, 项目id, { phase: "订单", node: "物流运输" }));
const 段 = async (金额: number, 收: number) => {
  await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 1, name: "发货前款", amount: 金额, currency: "CNY", triggerEvent: "签约", beforeShip: true, source: "手填" } });
  if (收) await prisma.entProjectPayment.create({ data: { projectId: 项目id, amount: 收, currency: "CNY", paidAt: T0, confirmedAt: T0, confirmedById: 财务.id, userId: 财务.id } });
};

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
afterEach(() => { 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("走一遍", () => {
  it("申请 → 备好 → 放行 → 安排 → 发货 → 签收，项目上的三格跟着走", async () => {
    await 开(true);
    const id = await 申请好();
    expect((await 单(id)).status).toBe("待备货");
    expect(await 备好(id)).toEqual({ ok: true });
    expect((await 单(id)).status).toBe("待放行");
    expect((await 项()).stockStatus).toBe("已备货");
    expect(await 放行(id)).toEqual({ ok: true });
    expect(await 以(发运, () => 货.安排发运(发运, id, { pickupAt: `${北京日(T0)}T09:00`, trackingNo: "T-1" }, T0))).toEqual({ ok: true });
    expect(await 以(发运, () => 货.点已发货(发运, id, {}, T0))).toEqual({ ok: true });
    expect(await 项()).toMatchObject({ logisticsStatus: "运输中", trackingNo: "T-1" });
    expect(await 以(销售, () => 货.签收(销售, id, T0))).toEqual({ ok: true });
    expect((await 项()).logisticsStatus).toBe("已签收");
    expect((await 单(id)).status).toBe("已签收");
  });

  it("预计发货日可以不填，填错了还是拦；没填的照样能备好、放行", async () => {
    await 开(true);
    expect(await 申请(销售, { expectedDay: "后天" })).toMatchObject({ ok: false, error: "预计发货日期写得不对" });
    expect(await 申请(销售, { expectedDay: "" })).toMatchObject({ ok: true });
    const id = (await prisma.entShipment.findFirstOrThrow({ where: { projectId: 项目id } })).id;
    expect((await 单(id)).expectedAt).toBeNull();
    expect(await 备好(id)).toEqual({ ok: true });
    expect(await 放行(id)).toEqual({ ok: true });
  });

  it("权限：别人的销售、主管、只读财务以外的人直接调动不了；岗位之间不串", async () => {
    await 开(true);
    for (const u of [别的销售, 主管, 财务, 生产, 发运]) expect((await 申请(u)).ok, u.name).toBe(false);
    const id = await 申请好();
    for (const u of [销售, 别的销售, 主管, 财务, 发运]) expect((await 备好(id, u)).ok, u.name).toBe(false);
    expect(await 备好(id)).toEqual({ ok: true });
    for (const u of [销售, 别的销售, 主管, 生产, 发运]) expect((await 放行(id, { verdict: "同意" }, u)).ok, u.name).toBe(false);
    for (const u of [别的销售, 主管, 财务]) expect((await 以(u, () => 货.撤回发货(u, id, "x", T0))).ok, u.name).toBe(false);
    expect((await 单(id)).status).toBe("待放行");
  });

  it("批量入口和摆数：不该办的人直接带编号调，拿不到数、一单也不写", async () => {
    await 开(true);
    const id = await 到待放行();
    for (const u of [销售, 别的销售, 主管, 生产, 发运]) {
      expect(await 以(u, () => 货.放行摆数(u, 项目id)), u.name).toBeNull();
      expect((await 批(u, id))[0].ok, u.name).toBe(false);
    }
    expect((await 单(id)).status).toBe("待放行");
    for (const u of [别的销售, 主管, 财务, 生产, 发运]) expect((await 以(u, () => 货.批量开通前已发货(u, [项目id], T0)))[0].ok, u.name).toBe(false);
    expect(await prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } })).toBeNull();
    expect((await 项()).node).toBe("生产备货");
  });

  it("等放行：进得了财务页的直达待办页签", async () => {
    await 开(true);
    const 放 = await 到待放行();
    for (const u of [财务, 管]) {
      const 行 = (await 通知(u)).filter((n) => n.title.includes("等财务放行发货"));
      expect(行.map((n) => [n.link, n.body]), u.name).toEqual([[`/invoicing?tab=${encodeURIComponent("待办")}&todo=${encodeURIComponent(`放行:${放}`)}`, "请到财务页处理。"]]);
    }
  });

  it("提申请的人自己也是财务：「等放行」不发给他", async () => {
    await 开(true);
    开票列表财务.add(销售.id);
    try {
      await setSetting(可标已开票键, [财务.id, 销售.id]); 刷(); 忘掉企业版范围(); await 开(true);
      const id = await 到待放行();
      const 等放行 = async (u: 人) => (await 通知(u)).filter((n) => n.dedupeKey.startsWith(`ship-ask:${id}:`)).length;
      expect([await 等放行(销售), await 等放行(财务)]).toEqual([0, 1]);
    } finally { 开票列表财务.delete(销售.id); }
  });

  it("放行、不放行、撤回后，「等放行」那条当场标已读", async () => {
    await 开(true);
    const id = await 到待放行();
    const 未读 = async () => (await 通知(财务)).filter((n) => n.dedupeKey.startsWith(`ship-ask:${id}:`) && !n.readAt).length;
    const 重置 = () => prisma.entNotice.updateMany({ where: { dedupeKey: { startsWith: "ship-ask:" } }, data: { readAt: null } });
    expect(await 未读()).toBe(1);
    expect(await 以(销售, () => 货.撤回发货(销售, id, "晚点发", T0))).toEqual({ ok: true });
    expect(await 未读()).toBe(0);
    await 以(销售, () => 货.再提发货(销售, id, new Date(T0.getTime() + 1000)));
    await 重置();
    expect(await 放行(id, { verdict: "不同意", reason: "款没到" })).toMatchObject({ ok: true });
    expect(await 未读()).toBe(0);
    await 以(销售, () => 货.再提发货(销售, id, new Date(T0.getTime() + 2000)));
    await 重置();
    expect(await 放行(id)).toMatchObject({ ok: true });
    expect(await 未读()).toBe(0);
  });

  it("系统管理员代点留记录；名单空着通知直接给系统管理员，给岗位的通知不带项目名和金额", async () => {
    await 开(true);
    await setSetting(指定人键, { 生产: [], 发运: [] }); 刷(); 忘掉企业版范围(); await 载入能力开关();
    const id = await 申请好();
    const 收到 = await 通知(管);
    expect(收到.length).toBe(1);
    expect(`${收到[0].title}${收到[0].body}`).not.toMatch(/编造项目|10000/);
    expect(await 备好(id, 管)).toEqual({ ok: true });
    expect((await 单(id)).adminDoneById).toBe(管.id);
  });

  it("请代办点成功：回提示「已请系统管理员代办」", async () => {
    await 开(true);
    const id = await 申请好();
    expect(await 以(销售, () => 货.请代办(销售, id, T0))).toEqual({ ok: true, 提示: "已请系统管理员代办" });
    expect((await 单(id)).adminAsked).toBe(true);
  });

  it("请代办时没有在职系统管理员：拒，没写库", async () => {
    await 开(true);
    const id = await 申请好();
    await prisma.user.update({ where: { id: 管.id }, data: { active: false } });
    刷(); 忘掉企业版范围(); await 载入能力开关();
    expect(await 以(销售, () => 货.请代办(销售, id, T0))).toEqual({ ok: false, error: "现在没有在职的系统管理员，请不到人代办" });
    expect((await 单(id)).adminAsked).toBe(false);
  });

  it("同时点放行只成一个；不同意写原因、能再提", async () => {
    await 开(true);
    const id = await 到待放行();
    expect((await 放行(id, { verdict: "不同意" })).ok).toBe(false);
    const rs = await Promise.all([放行(id, { verdict: "不同意", reason: "款没到" }), 放行(id, { verdict: "不同意", reason: "款没到" })]);
    expect(rs.filter((r) => r.ok).length).toBe(1);
    expect(await 以(销售, () => 货.再提发货(销售, id, T0))).toEqual({ ok: true });
    expect((await 单(id)).status).toBe("待放行");
  });

  it("填写框开着点再提（T-1444）：新地址一起存进去再送财务；改了货就回生产重备；填错了不送", async () => {
    await 开(true);
    const id = await 到待放行();
    const 退 = () => 放行(id, { verdict: "不同意", reason: "地址不对" });
    expect((await 退()).ok).toBe(true);
    expect(await 以(销售, () => 货.改完再提(销售, id, 表单({ address: "新的编造地址" }), T0))).toEqual({ ok: true });
    expect(await 单(id)).toMatchObject({ status: "待放行", address: "新的编造地址", verdict: null });
    expect((await 退()).ok).toBe(true);
    expect((await 以(销售, () => 货.改完再提(销售, id, 表单({ address: "" }), T0))).ok).toBe(false);
    expect(await 单(id)).toMatchObject({ status: "不同意", address: "新的编造地址" });
    expect(await 以(销售, () => 货.改完再提(销售, id, 表单({ content: "换了一批货" }), T0))).toEqual({ ok: true, 提示: "改的已存。货还要生产备好，备好后自动送财务" });
    expect(await 单(id)).toMatchObject({ status: "待备货", content: "换了一批货" });
  });

  it.each([["同意", {}], ["先发", { owedAmount: 100, owedCurrency: "CNY", promisedDay: 北京日(T0) }]])("%s不存「不同意的原因」", async (verdict, 补) => {
    await 开(true);
    const id = await 到待放行();
    expect(await 放行(id, { verdict, reason: "缓一缓", ...补 })).toMatchObject({ ok: true });
    expect((await 单(id)).verdictReason).toBeNull();
  });

  it("款没齐：同意被拦、批量不放，先发要写清欠多少哪天付，追款默认负责人", async () => {
    await 开(true);
    await 段(9000, 1000);
    const id = await 到待放行();
    const 数 = await 以(财务, () => 货.放行摆数(财务, 项目id));
    expect(数).toMatchObject({ 款齐: false, 按币: [{ 币种: "CNY", 合同总额: 10000, 已收: 1000, 发货前应收: 9000, 还差: 8000 }] });
    expect(await 放行(id)).toEqual({ ok: false, error: 货.发货话.款没到 });
    expect((await 批(财务, id))[0].ok).toBe(false);
    expect((await 放行(id, { verdict: "先发" })).ok).toBe(false);
    expect(await 放行(id, { verdict: "先发", owedAmount: 8000, owedCurrency: "CNY", promisedDay: 北京日(T0) })).toEqual({ ok: true });
    expect(await 单(id)).toMatchObject({ status: "已放行", chasedById: 销售.id, owedAmount: 8000 });
  });

  it("款齐的能批量放；没有付款阶段不自动判", async () => {
    await 开(true);
    const id = await 到待放行();
    expect((await 以(财务, () => 货.放行摆数(财务, 项目id)))!.款齐).toBeNull();
    expect((await 批(财务, id))[0].ok).toBe(false);
    await 段(10000, 10000); // 阶段要盖住整单应收 10000，少录了系统不自动判
    expect((await 批(财务, id))[0]).toMatchObject({ ok: true });
  });
});

describe("堵旁路", () => {
  it("手改已备货、没放行改运输中 / 已签收、停在生产备货往下走，都拦；放行后放开", async () => {
    await 开(true);
    // T-1756：销售改备货一律先说归生产管理；系统管理员改「已备货」仍要走发货申请
    expect(await 改({ stockStatus: "已备货" })).toEqual({ ok: false, error: 备货找管理员话 });
    expect(await 管改({ stockStatus: "已备货" })).toEqual({ ok: false, error: 备货只能点话 });
    expect(await 改({ logisticsStatus: "已签收" })).toEqual({ ok: false, error: 没放行物流话 });
    expect(await 改({ logisticsStatus: "运输中", trackingNo: "T-2" })).toEqual({ ok: false, error: 没放行物流话 });
    expect(await 推()).toEqual({ ok: false, error: 没放行推进话 });
    const id = await 到待放行();
    expect(await 放行(id)).toEqual({ ok: true });
    expect((await 改({ logisticsStatus: "已签收" })).ok).toBe(true);
    const r = await 推();
    expect(r.ok ? "" : r.error).not.toBe(没放行推进话);
  });

  it("关着照旧", async () => {
    await 开(false);
    expect((await 改({ stockStatus: "已备货" })).ok).toBe(true);
    expect((await 改({ logisticsStatus: "已签收" })).ok).toBe(true);
    const r = await 推();
    expect(r.ok ? "" : r.error).not.toBe(没放行推进话);
    expect(await 申请()).toEqual({ ok: false, error: 货.发货话.关着 });
    expect((await 以(销售, () => 货.开通前已发货(销售, 项目id, undefined, T0))).ok).toBe(false);
    expect(await prisma.entShipment.count()).toBe(0);
  });
});

describe("开通前已发货", () => {
  const 签 = () => prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 10000, currency: "CNY", createdAt: new Date(1_000_000_000_000) } as never });
  const 老 = async () => {
    await 开(true);
    await 记启用时间(T0); 刷(); await 载入能力开关();
    await 签();
  };
  it("老单一次过两步、标历史补录；财务退回时备货和物流一起清掉", async () => {
    await 老();
    expect((await 以(别的销售, () => 货.开通前已发货(别的销售, 项目id, undefined, T0))).ok).toBe(false);
    expect((await 以(管, () => 货.开通前已发货(管, 项目id, undefined, T0))).ok).toBe(false); // 负责人还在职
    expect(await 以(销售, () => 货.开通前已发货(销售, 项目id, undefined, T0))).toEqual({ ok: true });
    expect(await 项()).toMatchObject({ node: "安装实施", stockStatus: "已备货", logisticsStatus: "已签收" });
    expect((await 以(销售, () => 货.退回开通前已发货(销售, 项目id, "x", T0))).ok).toBe(false);
    expect(await 以(财务, () => 货.退回开通前已发货(财务, 项目id, "其实没发", T0))).toEqual({ ok: true });
    expect(await 项()).toMatchObject({ stockStatus: null, logisticsStatus: null });
    expect(await 改({ logisticsStatus: "已签收" })).toEqual({ ok: false, error: 没放行物流话 });
  });
  it("负责人停用的由系统管理员代点", async () => {
    await 老();
    await prisma.user.update({ where: { id: 销售.id }, data: { active: false } });
    刷(); 忘掉企业版范围(); await 载入能力开关();
    expect(await 以(管, () => 货.批量开通前已发货(管, [项目id], T0))).toEqual([{ id: 项目id, ok: true }]);
  });
  it("新单没有这个", async () => {
    await 开(true);
    await 记启用时间(new Date(1)); 刷(); await 载入能力开关();
    await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 销售.id, fromPhase: "商机", fromNode: "合同审批", toPhase: "订单", toNode: "生产备货", at: T0 } });
    expect(await 以(销售, () => 货.开通前已发货(销售, 项目id, undefined, T0))).toEqual({ ok: false, error: 货.发货话.只老单 });
    expect(货.发货话.只老单).not.toMatch(/无权|没有权限|只有.{0,24}(能|可以|才|有权)|仅.{0,12}(能|可)/); // 状态不对，不能读成没权限
  });
});

/** 启用后走进生产备货（和推节点同一个写入口） */
const 走进备货 = async () => {
  await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "合同审批" } }));
  await 看全部(() => prisma.$transaction((tx) => 改项目节点(tx, { projectId: 项目id, 从: { phase: "商机", node: "合同审批", result: null }, 到: { phase: "订单", node: "生产备货", result: null }, 操作人: 销售, 另写: {}, 留痕: { userId: 销售.id } })));
};
const 待办 = async () => 岗位发货单们("生产", 生产, await 读组织());
const 必填 = async (节点: Record<string, string[]>) => { await setSetting("orgRules", { 节点推进: { 开: true, 必填: 节点, 生效时刻: new Date(1).toISOString(), 范围: "全部" } }); 刷(); await 载入能力开关(); };

describe("定稿二-9 次序", () => {
  it("新进生产备货：不等负责人就进生产待办、请备货；备好后负责人再提才进待放行", async () => {
    await 开(true);
    await 走进备货();
    const 们 = await 看全部(() => prisma.entShipment.findMany());
    expect(们).toMatchObject([{ status: "待备货", requestedAt: null }]);
    expect((await 待办()).map((x) => x.id)).toEqual([们[0].id]);
    expect((await 待办()).map((x) => x.负责人)).toEqual([(await prisma.user.findUniqueOrThrow({ where: { id: 销售.id }, select: { name: true } })).name]); // 岗位看得到是哪位销售的单
    expect(JSON.stringify(await 待办())).not.toContain(销售.id); // 编号不带出去
    await prisma.user.update({ where: { id: 销售.id }, data: { active: false } });
    expect((await 待办())[0]?.负责人).toBeTruthy(); // 停用了仍写名字
    await prisma.user.update({ where: { id: 销售.id }, data: { active: true } });
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { ownerId: "" } }));
    expect((await 待办())[0]?.负责人).toBeNull(); // 没有负责人不报错
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { ownerId: 销售.id } }));
    expect((await 通知(生产)).map((n) => n.title).join()).toContain("请备货");
    expect(await 备好(们[0].id)).toMatchObject({ ok: true });
    expect((await 单(们[0].id)).status).toBe("已备好");
    expect(await 申请()).toEqual({ ok: true, id: 们[0].id });
    expect((await 单(们[0].id)).status).toBe("待放行");
  });

  it("负责人先提：照样显示在生产待办，两样齐了才进待放行", async () => {
    await 开(true);
    await 走进备货();
    const id = await 申请好();
    expect((await 单(id)).status).toBe("待备货");
    expect((await 待办()).map((x) => x.id)).toEqual([id]);
    await 备好(id);
    expect((await 单(id)).status).toBe("待放行");
  });

  it("名单空着给系统管理员；启用前就停着的老单不进待办；关着不建", async () => {
    await 开(false);
    await 走进备货();
    expect(await prisma.entShipment.count()).toBe(0);
    await 开(true);
    expect(await 待办()).toEqual([]);
    await setSetting(指定人键, { 生产: [], 发运: [] }); 刷(); 忘掉企业版范围(); await 载入能力开关();
    await 走进备货();
    expect((await 通知(管)).map((n) => n.title).join()).toContain("请备货");
    const { body } = await prisma.entNotice.findFirstOrThrow({ where: { userId: 管.id, title: { contains: "请备货" } } });
    expect(body).toContain("「生产管理名单」还没有设人，所以先发给系统管理员");
    expect(body).toContain("特殊职责");
  });

  it("生产名单里的人后来转成教练：备货通知改给系统管理员，写现在没有能办的人", async () => {
    await 开(true);
    const 生 = (JSON.parse((await prisma.setting.findUniqueOrThrow({ where: { key: 指定人键 } })).value) as { 生产: string[] }).生产;
    await prisma.entMember.updateMany({ where: { userId: { in: 生 } }, data: { bizRole: "coach" } }); 刷(); 忘掉企业版范围(); await 载入能力开关();
    await 走进备货();
    const { body } = await prisma.entNotice.findFirstOrThrow({ where: { userId: 管.id, title: { contains: "请备货" } } });
    expect(body).toContain("「生产管理名单」里现在没有能办的人，所以先发给系统管理员");
    expect(await prisma.entNotice.count({ where: { userId: { in: 生 }, title: { contains: "请备货" } } })).toBe(0);
  });

  it("请代办写的是有人请代办，不说名单没设人；发运名单里的系统管理员收备货通知，写生产名单没设人", async () => {
    await 开(true);
    await setSetting(指定人键, { 生产: [], 发运: [管.id] }); 刷(); 忘掉企业版范围(); await 载入能力开关();
    await 走进备货();
    const 文 = async (含: string) => (await prisma.entNotice.findFirstOrThrow({ where: { userId: 管.id, title: { contains: 含 } } })).body;
    expect(await 文("请备货")).toContain("「生产管理名单」还没有设人");
    const id = await 申请好();
    expect(await 以(销售, () => 货.请代办(销售, id, T0))).toMatchObject({ ok: true });
    expect(await 文("请您代办")).toBe("有人在项目页点了「请系统管理员代办」。请到「发货待办」处理。");
  });

  it.each([["没填名称的写编号", "", 29158, "客户 NO.29158"], ["只有简称的写简称", "", null, "客户「编造简称」"], ["名称是号码的写编号", "13900001234", 29159, "客户 NO.29159"]] as const)("标题不留空引号：%s", async (_n, name, no, 叫) => {
    await 开(true);
    const { customerId } = await 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { customerId: true } }));
    await 看全部(() => prisma.customer.update({ where: { id: customerId }, data: { name, customerNo: no, shortName: no ? null : "编造简称" } }));
    await 走进备货();
    const 一 = (await 通知(生产)).map((n) => n.title);
    expect(一).toEqual([expect.stringMatching(new RegExp(`^${叫}的项目「编造项目甲」有一单进了生产备货，请备货$`))]);
    expect((await prisma.entNotice.findFirstOrThrow({ where: { userId: 生产.id } })).body).toBe("请到「发货待办」处理。");
    await 申请好();
    for (const n of await 通知(生产)) expect(n.title).toMatch(new RegExp(`^${叫.replace(".", "\\.")}的项目「编造项目甲」有一单`));
  });

  it("项目名里夹着手机号：备货通知标题不带整号（T-1546）", async () => {
    await 开(true);
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { name: "编造项目 13900001234" } }));
    await 走进备货();
    const 题 = (await 通知(生产)).map((n) => n.title);
    expect(题).toHaveLength(1);
    expect(题[0]).toContain("编造项目");
    expect(题[0]).not.toContain("13900001234");
  });

  it("系统自动建、没人动过的单不算财务记录；动过就算", async () => {
    await 开(true);
    await 走进备货();
    expect((await 钱(prisma, 项目id)).财务).toBeUndefined();
    await 申请好();
    const 数 = await 钱(prisma, 项目id);
    expect(数.财务).toBe(1);
    expect(阶段和钱拦({ name: "编造项目甲", phase: "商机" }, "并掉", 数)).toContain("「编造项目甲」有财务记录，不能合并");
  });
});

describe("当场推节点、撤回退回", () => {
  it("放行当场推到物流运输、记真人；撤回退回生产备货；再放行还能推", async () => {
    await 开(true);
    await 必填({ 生产备货: ["已备货"], 物流运输: ["已签收"] });
    const id = await 申请好();
    const 好 = await 备好(id);
    expect(好).toMatchObject({ ok: true, 还差: ["财务同意发货"] });
    expect((await 项()).node).toBe("生产备货");
    expect(await 放行(id)).toMatchObject({ ok: true, 推到: "物流运输" });
    expect((await 项()).node).toBe("物流运输");
    expect((await 看全部(() => prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: 项目id, toNode: "物流运输" } }))).userId).toBe(财务.id);
    expect(await 以(销售, () => 货.撤回发货(销售, id, "晚点发", T0))).toEqual({ ok: true });
    expect((await 项()).node).toBe("生产备货");
    expect(await 以(销售, () => 货.再提发货(销售, id, T0))).toEqual({ ok: true });
    expect(await 放行(id)).toMatchObject({ ok: true, 推到: "物流运输" });
  });

  it("签收后当场推；开通前已发货退回时节点退回原处", async () => {
    await 开(true);
    await 记启用时间(T0); 刷(); await 载入能力开关();
    await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 10000, currency: "CNY", createdAt: new Date(1_000_000_000_000) } as never });
    expect(await 以(销售, () => 货.开通前已发货(销售, 项目id, undefined, T0))).toEqual({ ok: true });
    expect(await 以(财务, () => 货.退回开通前已发货(财务, 项目id, "没发", T0))).toEqual({ ok: true });
    expect((await 项()).node).toBe("生产备货");
  });
});

describe("旁路和白名单", () => {
  const 导 = <T,>(fn: (tx: Parameters<typeof 改项目节点>[0]) => Promise<T>) => 看全部(() => prisma.$transaction(fn));
  const 现值 = { stage: "生产备货", status: "OPEN", name: "编造项目甲" };

  it("导入更新：没放行的阶段不写、别的照写、说原因；放行了能写；关着照旧", async () => {
    await 开(true);
    const 记下: string[] = [];
    const 改动: Record<string, unknown> = { stage: "安装实施", name: "编造项目乙" };
    expect(await 导((tx) => 跳过位置格(tx, 项目id, { 改动, 冲: {}, before: {}, 上次: {}, 新上次: {} }, async (话) => { 记下.push(话); }))).toBe(true);
    expect(改动).toEqual({ name: "编造项目乙" });
    expect(记下).toEqual([导入没放行话]);
    await 导((tx) => 导入改项目(tx, 项目id, { stage: "安装实施", name: "编造项目乙" }, 现值, T0.toISOString(), 管.id));
    expect(await 项()).toMatchObject({ node: "生产备货", name: "编造项目乙" });
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, preShipped: true } });
    await 导((tx) => 导入改项目(tx, 项目id, { stage: "安装实施" }, 现值, T0.toISOString(), 管.id));
    expect((await 项()).node).toBe("安装实施");
  });

  it("导入新建的历史项目放行、标历史补录，不算财务记录；停在生产备货的不标", async () => {
    await 开(true);
    const 建 = (stage: string) => 导((tx) => 建项目(tx, { name: `编造${stage}`, customerId: 客户id, ownerId: 销售.id, stage, status: "OPEN" }, T0.toISOString(), undefined, 管.id));
    const 过了 = await 建("安装实施"), 没过 = await 建("生产备货");
    expect(await prisma.entProjectFinance.findUnique({ where: { projectId: 过了 } })).toMatchObject({ preShipped: true });
    expect(await prisma.entProjectFinance.findUnique({ where: { projectId: 没过 } })).toBeNull();
    expect((await 钱(prisma, 过了)).财务).toBeUndefined();
  });

  it("导入的历史单停在生产备货：不进生产待办，负责人点「需要发货」才进", async () => {
    await 开(true);
    项目id = await 导((tx) => 建项目(tx, { name: "编造历史单", customerId: 客户id, ownerId: 销售.id, stage: "生产备货", status: "OPEN" }, T0.toISOString(), undefined, 管.id));
    刷(); 忘掉企业版范围(); await 载入能力开关();
    expect(await 待办()).toEqual([]);
    const id = await 申请好();
    expect((await 待办()).map((x) => x.id)).toEqual([id]);
  });

  it("生产只改得了三列、改不了别的项目", async () => {
    await 开(true);
    await expect(导((tx) => 货.写项目货(tx, 项目id, { stockStatus: "已备货", amount: 1 } as never))).rejects.toThrow("三列");
    expect((await 项()).stockStatus).toBeNull();
    const 别的 = (await prisma.project.create({ data: { name: "编造项目丙", customerId: 客户id, ownerId: 别的销售.id, creatorId: 别的销售.id, phase: "订单", node: "生产备货" } })).id;
    expect((await 备好(别的)).ok).toBe(false);
    expect((await 以(生产, () => 货.需要发货(生产, 别的, 表单(), T0))).ok).toBe(false);
    expect((await 以(生产, () => 货.开通前已发货(生产, 别的, undefined, T0))).ok).toBe(false);
    expect((await 以(生产, () => 改项目(生产, 别的, { stockStatus: "已备货" }))).ok).toBe(false);
    expect(await 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 别的 } }))).toMatchObject({ stockStatus: null });
  });

  it("给生产、发运的返回、待办、通知里没有金额、欠款、原因、合同", async () => {
    await 开(true);
    await 必填({ 生产备货: ["已备货", "合同金额"], 物流运输: ["已签收"] });
    await 段(9234, 1111);
    await 走进备货();
    const id = await 申请好();
    const 返: unknown[] = [await 备好(id), await 待办()];
    await 放行(id, { verdict: "先发", owedAmount: 8123, owedCurrency: "CNY", promisedDay: 北京日(T0), reason: "机密原因" });
    返.push(await 以(发运, () => 货.安排发运(发运, id, { pickupAt: `${北京日(T0)}T09:00`, trackingNo: "T-9" }, T0)));
    返.push(await 以(发运, () => 货.点已发货(发运, id, {}, T0)), await 待办());
    for (const u of [生产, 发运]) 返.push((await 通知(u)).map((n) => [n.title, n.body]));
    const 全 = JSON.stringify(返);
    expect(全).not.toMatch(/金额|欠|机密|合同|款|8123|9234|1111|10000|owed|verdict|contract|amount/i);
  });
});

const 项改 = (data: Record<string, unknown>) => 看全部(() => prisma.project.update({ where: { id: 项目id }, data }));
const 默认必填 = () => 必填({ 生产备货: ["已备货"], 物流运输: ["已签收", "物流单号"] });
const 到已放行 = async (补: Record<string, unknown> = {}) => { const id = await 申请好(补); expect((await 备好(id)).ok).toBe(true); expect((await 放行(id)).ok).toBe(true); return id; };
const 撤 = (id: string) => 以(销售, () => 货.撤回发货(销售, id, "晚点发", T0));
const 销 = (id: string) => 以(销售, () => 货.取消发货(销售, id, "不发了", T0));
const 发走 = (id: string) => 以(发运, () => 货.点已发货(发运, id, { trackingNo: "T-5" }, T0));
const 老单启用 = async () => {
  await 记启用时间(T0); 刷(); await 载入能力开关();
  await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 10000, currency: "CNY", createdAt: new Date(1_000_000_000_000) } as never });
};

describe("修审 1：撤回、取消、退回以后退回生产备货", () => {
  it("放行后物流手动填过、节点自动走过：撤回退回生产备货，物流状态和单号清掉", async () => {
    await 开(true);
    await 默认必填();
    const id = await 到已放行();
    expect((await 改({ trackingNo: "T-3", logisticsStatus: "已签收" })).ok).toBe(true);
    expect((await 项()).node).toBe("安装实施");
    expect((await 撤(id)).ok).toBe(true);
    expect(await 项()).toMatchObject({ node: "生产备货", logisticsStatus: null, trackingNo: null, stockStatus: "已备货" });
  });
  it("放行时没自动推、后来手动推过：取消也退回", async () => {
    await 开(true);
    const id = await 到已放行();
    expect((await 推()).ok).toBe(true);
    expect((await 改({ logisticsStatus: "运输中", trackingNo: "T-4" })).ok).toBe(true);
    expect((await 销(id)).ok).toBe(true);
    expect(await 项()).toMatchObject({ node: "生产备货", logisticsStatus: null, trackingNo: null });
  });
  it("开通前就走过备货的老单：放行后撤回，节点和物流不动", async () => {
    await 开(true);
    await 老单启用();
    await 项改({ node: "物流运输", stockStatus: "已备货", logisticsStatus: "运输中", trackingNo: "T-old" });
    const id = await 申请好();
    expect((await 放行(id)).ok).toBe(true);
    expect((await 撤(id)).ok).toBe(true);
    expect(await 项()).toMatchObject({ node: "物流运输", logisticsStatus: "运输中", trackingNo: "T-old" });
  });
  it("退回开通前已发货：后来又往下走过也退回生产备货", async () => {
    await 开(true);
    await 老单启用();
    expect((await 以(销售, () => 货.开通前已发货(销售, 项目id, undefined, T0))).ok).toBe(true);
    await 项改({ node: "验收交付" });
    expect((await 以(财务, () => 货.退回开通前已发货(财务, 项目id, "没发", T0))).ok).toBe(true);
    expect(await 项()).toMatchObject({ node: "生产备货", logisticsStatus: null, stockStatus: null });
  });
  it("退回开通前已发货：后来有单真的点了已发货的，项目不动", async () => {
    await 开(true);
    await 老单启用();
    expect((await 以(销售, () => 货.开通前已发货(销售, 项目id, undefined, T0))).ok).toBe(true);
    const id = await 申请好();
    // 标记写上去的「已备货」不是为新单备的（修审 2 单第二条：标过以后提新单，没备好过进待备货）
    expect((await 单(id)).status).toBe("待备货");
    expect((await 备好(id)).ok).toBe(true);
    expect((await 放行(id)).ok).toBe(true);
    expect((await 发走(id)).ok).toBe(true);
    const 前 = await 项();
    expect((await 以(财务, () => 货.退回开通前已发货(财务, 项目id, "没发", T0))).ok).toBe(true);
    expect(await 项()).toMatchObject({ node: 前.node, logisticsStatus: 前.logisticsStatus, trackingNo: "T-5", stockStatus: "已备货" });
  });
  it("上一张签收过、退回重做的第二张没放行：不能靠第一张往下推；进生产备货也不再建空单", async () => {
    await 开(true);
    const id = await 到已放行();
    expect((await 发走(id)).ok).toBe(true);
    expect((await 以(销售, () => 货.签收(销售, id, T0))).ok).toBe(true);
    await 走进备货();
    expect(await prisma.entShipment.count()).toBe(1);
    await 项改({ stockStatus: null, logisticsStatus: null });
    await 申请好();
    expect(await 推()).toEqual({ ok: false, error: 没放行推进话 });
  });
});

describe("修审 1：自提、判不了、异常结局", () => {
  it("默认必填：自提不填物流单号也能签收推过去", async () => {
    await 开(true);
    await 默认必填();
    const id = await 到已放行({ method: "自提" });
    expect((await 以(销售, () => 货.填自提时间(销售, id, { pickupAt: `${北京日(T0)}T09:00` }, T0))).ok).toBe(true);
    expect((await 以(发运, () => 货.点已发货(发运, id, {}, T0))).ok).toBe(true);
    expect(await 以(销售, () => 货.签收(销售, id, T0))).toMatchObject({ ok: true, 推到: "安装实施" });
  });
  it("一个币种没收齐、另一个没有付款阶段：款齐是 false，同意被拦", async () => {
    await 开(true);
    await 项改({ currency: "USD", contractCurrency: "USD" });
    await 段(20000, 0);
    const id = await 到待放行();
    expect((await 以(财务, () => 货.放行摆数(财务, 项目id)))!.款齐).toBe(false);
    expect(await 放行(id)).toEqual({ ok: false, error: 货.发货话.款没到 });
  });
  it("判不了的：摆数说原因，单张同意要带确认", async () => {
    await 开(true);
    const id = await 到待放行();
    expect((await 以(财务, () => 货.放行摆数(财务, 项目id)))!.不自动判).toContain("没有付款阶段");
    const r = await 放行(id, { verdict: "同意", confirmUnjudged: false });
    expect(r.ok ? "" : r.error).toContain("没有付款阶段");
    expect((await 单(id)).status).toBe("待放行");
    expect((await 放行(id)).ok).toBe(true);
  });
  it("标了异常结局：备好、放行、安排、已发货都不许，待办不列；已发货的仍能签收", async () => {
    await 开(true);
    const id = await 申请好();
    await 项改({ result: "异常状态" });
    expect((await 备好(id)).ok).toBe(false);
    expect(await 待办()).toEqual([]);
    await 项改({ result: null }); await 备好(id);
    await 项改({ result: "异常状态" });
    expect((await 放行(id)).ok).toBe(false);
    await 项改({ result: null }); expect((await 放行(id)).ok).toBe(true);
    await 项改({ result: "异常状态" });
    expect((await 以(发运, () => 货.安排发运(发运, id, { pickupAt: `${北京日(T0)}T09:00` }, T0))).ok).toBe(false);
    expect((await 发走(id)).ok).toBe(false);
    await 项改({ result: null, phase: "商机", node: "合同审批" });
    expect((await 发走(id)).ok).toBe(false);
    await 项改({ phase: "订单", node: "生产备货" }); expect((await 发走(id)).ok).toBe(true);
    await 项改({ result: "异常状态" });
    expect((await 以(销售, () => 货.签收(销售, id, T0))).ok).toBe(true);
  });
});

describe("总控定 A、B", () => {
  it("导入更新把项目放到生产备货：不建发货单、不请备货", async () => {
    await 开(true);
    await 项改({ node: "首款到账" });
    await 看全部(() => prisma.$transaction((tx) => 导入改项目(tx, 项目id, { stage: "生产备货" }, { stage: "首款到账", status: "OPEN", name: "编造项目甲" }, T0.toISOString(), 管.id)));
    expect((await 项()).node).toBe("生产备货");
    expect(await prisma.entShipment.count()).toBe(0);
    expect(await 通知(生产)).toEqual([]);
  });
  it("待放行时改了货：退回待备货、备好清掉、通知生产、申请保留；财务拿旧版本放行被拒", async () => {
    await 开(true);
    const id = await 到待放行();
    const 旧版 = await 版(id);
    expect((await 以(销售, () => 货.改发货申请(销售, id, 表单({ content: "设备十套" })))).ok).toBe(true);
    expect(await 单(id)).toMatchObject({ status: "待备货", readyAt: null, readyById: null, requestedAt: T0, content: "设备十套" });
    expect((await 项()).stockStatus).toBeNull();
    expect((await 通知(生产)).map((n) => n.title).join()).toContain("按新内容备货");
    expect(await 放行(id, { verdict: "同意", version: 旧版 })).toEqual({ ok: false, error: 货.发货话.内容改过 });
    expect((await 备好(id)).ok).toBe(true);
    expect((await 单(id)).status).toBe("待放行");
  });
  it("只改地址不退；财务页面上是旧地址时放行被拒，刷新后能放", async () => {
    await 开(true);
    const id = await 到待放行();
    const 旧版 = await 版(id);
    expect((await 以(销售, () => 货.改发货申请(销售, id, 表单({ address: "编造新地址" })))).ok).toBe(true);
    expect((await 单(id)).status).toBe("待放行");
    expect(await 放行(id, { verdict: "同意", version: 旧版 })).toEqual({ ok: false, error: 货.发货话.内容改过 });
    expect((await 放行(id)).ok).toBe(true);
  });
});

describe("修审 1：建议项", () => {
  it("给岗位的「还差」只回白名单里的项名", async () => {
    await 开(true);
    await 必填({ 生产备货: ["已备货", "预算能力"] });
    const id = await 申请好();
    expect(await 备好(id)).toMatchObject({ ok: true, 还差: ["财务同意发货", "别的必填项（请负责人在项目页看）"] });
  });
  it("别人安排过的要确认才能改；发运点已发货也记上阶段的发货事件", async () => {
    await 开(true);
    const 二 = await 造人("y2", "测试发运乙", "SALES", "sales");
    await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id, 二.id] }); 刷(); 忘掉企业版范围(); await 载入能力开关();
    await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 1, name: "尾款", amount: 100, currency: "CNY", triggerEvent: "发货", source: "手填" } });
    const id = await 到已放行();
    const 时 = { pickupAt: `${北京日(T0)}T09:00`, trackingNo: "T-1" };
    expect((await 以(发运, () => 货.安排发运(发运, id, 时, T0))).ok).toBe(true);
    expect((await 以(二, () => 货.安排发运(二, id, { ...时, trackingNo: "T-2" }, T0))).ok).toBe(false);
    expect((await 以(二, () => 货.安排发运(二, id, { ...时, trackingNo: "T-2", overwrite: true, 看过安排: T0.toISOString() }, T0))).ok).toBe(true);
    expect((await 以(发运, () => 货.点已发货(发运, id, {}, T0))).ok).toBe(true);
    expect((await 项()).trackingNo).toBe("T-2");
    expect((await prisma.entPaymentStage.findFirstOrThrow({ where: { projectId: 项目id, triggerEvent: "发货" } })).eventAt).toEqual(T0);
  });
  it("看过现有安排后安排人又改了：确认不盖，带回新的那版；看过新版再确认才盖", async () => {
    await 开(true);
    const 二 = await 造人("y2", "测试发运乙", "SALES", "sales");
    await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id, 二.id] }); 刷(); 忘掉企业版范围(); await 载入能力开关();
    const id = await 到已放行();
    const 时 = { pickupAt: `${北京日(T0)}T09:00`, trackingNo: "T-1", note: "走南门" };
    const 后 = (分: number) => new Date(T0.getTime() + 分 * 60_000);
    const 改成 = (x: Record<string, unknown>, 现在: Date) => 以(二, () => 货.安排发运(二, id, { ...时, trackingNo: "T-2", ...x }, 现在));
    expect((await 以(发运, () => 货.安排发运(发运, id, 时, T0))).ok).toBe(true);
    expect(await 改成({}, 后(1))).toMatchObject({ ok: false, 安排版本: T0.toISOString(), error: expect.stringContaining(`到车 ${北京日(T0)} 09:00 · 单号 T-1 · 备注 走南门`) });
    expect((await 以(发运, () => 货.安排发运(发运, id, { ...时, trackingNo: "T-3" }, 后(2)))).ok).toBe(true);
    expect(await 改成({ overwrite: true, 看过安排: T0.toISOString() }, 后(3))).toMatchObject({ ok: false, 安排版本: 后(2).toISOString(), error: expect.stringContaining("单号 T-3") });
    expect(await 单(id)).toMatchObject({ trackingNo: "T-3", arrangedById: 发运.id });
    expect((await 改成({ overwrite: true, 看过安排: 后(2).toISOString() }, 后(4))).ok).toBe(true);
    expect(await 单(id)).toMatchObject({ trackingNo: "T-2", arrangedById: 二.id });
  });
  it("只填过无定金 / 订单确认 / 实际结清的也算有财务记录", async () => {
    await 开(true);
    for (const data of [{ noDeposit: true }, { orderConfirmAt: T0 }, { actualSettledAt: T0 }]) {
      await prisma.entProjectFinance.deleteMany({ where: { projectId: 项目id } });
      await prisma.entProjectFinance.create({ data: { projectId: 项目id, preShipped: true, preShippedById: "系统:导入历史补录", ...data } });
      expect((await 钱(prisma, 项目id)).财务, Object.keys(data)[0]).toBe(1);
    }
  });
});

/** 第二轮修审：两条规矩（放行依据、要不要重新备货）各条路走一遍 */
const T1 = new Date(T0.getTime() + 1000);
const 晚放行 = async (id: string) => { const version = await 版(id); return 以(财务, () => 货.放行发货(财务, id, { version, confirmUnjudged: true, verdict: "同意" }, T1)); };
const 晚再提 = (id: string) => 以(销售, () => 货.再提发货(销售, id, T1));
const 提 = async (补: Record<string, unknown> = {}) => { const r = await 申请(销售, 补); if (!r.ok) throw new Error(r.error); return (await 单(r.id)).status; };
const 签完第一张 = async () => { const id = await 到已放行(); expect((await 发走(id)).ok).toBe(true); expect((await 以(销售, () => 货.签收(销售, id, T0))).ok).toBe(true); return id; };
const 标开通前 = async () => { await 老单启用(); expect((await 以(销售, () => 货.开通前已发货(销售, 项目id, undefined, T0))).ok).toBe(true); };
const 退标 = () => 以(财务, () => 货.退回开通前已发货(财务, 项目id, "没发", T0));

describe("修审 2 一：撤回、取消、退回只看放行依据", () => {
  it("甲：标了异常再撤回 / 取消，节点照退、结局不动", async () => {
    for (const 收 of [撤, 销]) {
      await prisma.entShipment.deleteMany(); await 项改({ node: "生产备货", result: null, stockStatus: null });
      await 开(true);
      const id = await 到已放行();
      expect((await 推()).ok).toBe(true);
      await 项改({ result: "异常状态", logisticsStatus: "运输中", trackingNo: "T-6" });
      expect((await 收(id)).ok).toBe(true);
      expect(await 项()).toMatchObject({ node: "生产备货", result: "异常状态", logisticsStatus: null, trackingNo: null });
    }
  });
  it("甲：交付结清的不许撤回 / 取消已放行的单", async () => {
    await 开(true);
    const id = await 到已放行();
    await 项改({ node: "尾款结算", result: "成功交付" });
    for (const 收 of [撤, 销]) expect(await 收(id)).toEqual({ ok: false, error: "先把进程改回去" });
    expect((await 单(id)).status).toBe("已放行");
  });
  it("乙：「放行时已过」只认那一次放行，再放行后撤回照退", async () => {
    await 开(true);
    await 老单启用();
    await 项改({ node: "物流运输", stockStatus: "已备货" });
    const id = await 申请好();
    expect((await 放行(id)).ok).toBe(true);
    expect((await 撤(id)).ok).toBe(true);
    await 项改({ node: "生产备货" });
    expect((await 晚再提(id)).ok).toBe(true);
    expect((await 晚放行(id)).ok).toBe(true);
    expect((await 推()).ok).toBe(true);
    expect((await 撤(id)).ok).toBe(true);
    expect((await 项()).node).toBe("生产备货");
  });
  it("丙：第一张签收过，第二张撤回 / 取消照样退回，也不能靠第一张往下推", async () => {
    for (const 收 of [撤, 销]) {
      await prisma.entShipment.deleteMany(); await 项改({ node: "生产备货", stockStatus: null, logisticsStatus: null });
      await 开(true);
      await 签完第一张();
      await 项改({ node: "生产备货", logisticsStatus: null });
      const 二 = await 申请好();
      expect((await 备好(二)).ok).toBe(true);
      expect((await 放行(二)).ok).toBe(true);
      expect((await 推()).ok).toBe(true);
      expect((await 收(二)).ok).toBe(true);
      expect((await 项()).node).toBe("生产备货");
      expect(await 推()).toEqual({ ok: false, error: 没放行推进话 });
    }
  });
});

describe("放行后两个岗位收到的话（T-1714）", () => {
  const 话 = async (u: 人) => (await 通知(u)).map((n) => n.title).filter((t) => t.includes("可以发货了")).map((t) => t.replace(/^客户「编造客户一」/, ""));
  const 放一单 = async () => { await 开(true); expect(await 放行(await 到待放行())).toMatchObject({ ok: true }); };
  it("发运请叫车，生产只知会", async () => {
    await 放一单();
    expect([await 话(发运), await 话(生产)]).toEqual([["可以发货了，请叫车"], ["可以发货了，发运会安排车"]]);
  });
  it("生产、发运是同一人：只一条叫车", async () => {
    await setSetting(指定人键, { 生产: [生产.id], 发运: [生产.id] }); 刷();
    await 放一单();
    expect(await 话(生产)).toEqual(["可以发货了，请叫车"]);
  });
  it("没设名单、系统管理员代收：照旧请叫车", async () => {
    await setSetting(指定人键, { 生产: [], 发运: [发运.id] }); 刷();
    await 开(true);
    const id = await 申请好();
    expect(await 备好(id, 管)).toEqual({ ok: true });
    expect(await 放行(id)).toMatchObject({ ok: true });
    expect(await 话(管)).toEqual(["可以发货了，请叫车"]);
  });
});

describe("修审 2 二：要不要重新备货", () => {
  it("撤回后直接再点「需要发货」：同内容直接待放行，改了货进待备货并通知生产", async () => {
    await 开(true);
    const id = await 到已放行();
    await 撤(id);
    expect(await 提()).toBe("待放行");
    await 撤(id);
    expect(await 提({ content: "设备十套" })).toBe("待备货");
    expect(await 单(id)).toMatchObject({ readyAt: null, readyById: null });
    expect((await 项()).stockStatus).toBeNull();
    // 放行、撤回放行过的单也各告诉生产一次（states.ts 发货表的通知列）
    expect((await 通知(生产)).map((n) => n.title).sort()).toEqual(["可以发货了，发运会安排车", "有一单要发货，请备货", "有一单要发货，请备货", "的发货撤回了，先别出车"].map((t) => `客户「编造客户一」${t}`).sort());
  });
  it("取消后重提：同内容直接待放行，改了货进待备货", async () => {
    await 开(true);
    await 销(await 到待放行());
    expect(await 提()).toBe("待放行");
    await 销((await 看全部(() => prisma.entShipment.findFirstOrThrow({ where: { status: "待放行" } }))).id);
    expect(await 提({ content: "设备十套" })).toBe("待备货");
    expect((await 项()).stockStatus).toBeNull();
  });
  it("第一张签收后提第二张：同样的货也进待备货", async () => {
    await 开(true);
    await 签完第一张();
    expect(await 提()).toBe("待备货");
    expect((await 项()).stockStatus).toBeNull();
  });
  it("标过「开通前已发货」后提新单：进待备货", async () => {
    await 开(true);
    await 标开通前();
    expect(await 提()).toBe("待备货");
    expect((await 项()).stockStatus).toBeNull();
  });
  it("再提时备货状态已经不在了：进待备货，不直接送财务", async () => {
    await 开(true);
    const id = await 到待放行();
    await 撤(id);
    await 项改({ stockStatus: null });
    expect((await 晚再提(id)).ok).toBe(true);
    expect((await 单(id)).status).toBe("待备货");
  });
  it("取消后节点退出去再走进生产备货：自动单是待备货", async () => {
    await 开(true);
    await 销(await 到待放行());
    await 走进备货();
    expect(await 看全部(() => prisma.entShipment.findFirstOrThrow({ orderBy: { seq: "desc" } }))).toMatchObject({ status: "待备货", requestedAt: null });
    expect((await 项()).stockStatus).toBeNull();
  });
});

describe("修审 2 三：退回「开通前已发货」时走了新单的", () => {
  it("新单已放行：只撤标记，备货状态、物流、节点不动", async () => {
    await 开(true);
    await 标开通前();
    const id = await 申请好();
    expect((await 备好(id)).ok).toBe(true);
    expect((await 放行(id)).ok).toBe(true);
    const 前 = await 项();
    expect((await 退标()).ok).toBe(true);
    expect(await 项()).toMatchObject({ node: 前.node, stockStatus: "已备货", logisticsStatus: 前.logisticsStatus });
  });
  it("新单备好了还没放行：节点和物流退回，新单带来的备货状态留着", async () => {
    await 开(true);
    await 标开通前();
    const id = await 申请好();
    expect((await 备好(id)).ok).toBe(true);
    expect((await 退标()).ok).toBe(true);
    expect(await 项()).toMatchObject({ node: "生产备货", stockStatus: "已备货", logisticsStatus: null });
    expect((await 单(id)).status).toBe("待放行");
  });
});

describe("修审 2 四：待备货时改货，备好要比版本", () => {
  it("改了货通知生产；页面还是旧内容时点备好被拒", async () => {
    await 开(true);
    const id = await 申请好();
    const 旧版 = await 版(id);
    expect((await 以(销售, () => 货.改发货申请(销售, id, 表单({ content: "设备十套" }), T1))).ok).toBe(true);
    expect((await 通知(生产)).length).toBe(2);
    expect(await 以(生产, () => 货.货已备好(生产, id, 旧版, T0))).toEqual({ ok: false, error: 货.发货话.内容改过 });
    expect((await 单(id)).status).toBe("待备货");
    expect((await 待办())[0]).toMatchObject({ 版本: await 版(id) });
    expect((await 备好(id)).ok).toBe(true);
  });
});

describe("修审 2 五：批量放行", () => {
  it("超过 200 单：多出的逐单回「这次没处理，请分批」", async () => {
    await 开(true);
    const r = await 以(财务, () => 货.批量放行(财务, Array.from({ length: 202 }, (_, i) => ({ id: `none${i}`, version: "" })), T0));
    expect(r.length).toBe(202);
    expect(r.slice(200)).toEqual([200, 201].map((i) => ({ id: `none${i}`, ok: false, error: "这次没处理，请分批" })));
  });
  it("带旧版本批量放行：那一单被拒", async () => {
    await 开(true);
    await 段(10000, 10000);
    const id = await 到待放行();
    const version = await 版(id);
    await 以(销售, () => 货.改发货申请(销售, id, 表单({ address: "编造新地址" })));
    expect(await 以(财务, () => 货.批量放行(财务, [{ id, version }], T0))).toEqual([{ id, ok: false, error: 货.发货话.内容改过 }]);
    expect((await 单(id)).status).toBe("待放行");
  });
  it("版本比过以后、写库之前内容变了：放行事务里挡住", async () => {
    await 开(true);
    const id = await 到待放行();
    写前.fn = () => 系统写(() => 看全部(() => prisma.entShipment.update({ where: { id }, data: { address: "编造插队地址" } })));
    expect(await 放行(id, { verdict: "不同意", reason: "款没到" })).toEqual({ ok: false, error: 货.发货话.处理过 });
    expect(写前.fn).toBeNull();
    expect((await 单(id)).status).toBe("待放行");
  });
});

describe("修审 2 六：岗位只能动待办里列得出的单", () => {
  it("系统自动建、没人提的单：进了公海或退出生产备货，点不了备好", async () => {
    await 开(true);
    await 走进备货();
    const { id } = await 看全部(() => prisma.entShipment.findFirstOrThrow());
    await 项改({ pooledAt: T0 });
    expect(await 待办()).toEqual([]);
    expect((await 备好(id)).ok).toBe(false);
    await 项改({ pooledAt: null, node: "首款到账" });
    expect((await 备好(id)).ok).toBe(false);
    expect((await 单(id)).status).toBe("待备货");
    await 项改({ node: "生产备货" });
    expect((await 备好(id)).ok).toBe(true);
  });
});

describe("第五轮审查：真发过货的、最近真备好过的", () => {
  const 办成 = async (r: Promise<{ ok: boolean }>) => expect(await r).toMatchObject({ ok: true });
  /** 提一张 → 备好；回单号。同内容免重备直接进待放行的不用再点备好 */
  const 备一张 = async (content: string) => {
    const r = await 申请(销售, { content });
    if (!r.ok) throw new Error(r.error);
    if ((await 单(r.id)).status === "待备货") await 办成(备好(r.id));
    return r.id;
  };
  const 发完 = async (content = "设备一套") => { const id = await 备一张(content); await 办成(放行(id)); await 办成(发走(id)); await 办成(以(销售, () => 货.签收(销售, id, T0))); };
  const 货位 = async () => { const p = await 项(); return { node: p.node, logisticsStatus: p.logisticsStatus, trackingNo: p.trackingNo }; };
  const 请过 = async () => (await 通知(生产)).filter((n) => n.title.includes("备货")).length;
  /** 再提这批货：进待备货、「已备货」清空、生产多收一条 */
  const 应重备 = async (content: string) => {
    const 前 = await 请过();
    expect(await 提({ content })).toBe("待备货");
    expect((await 项()).stockStatus).toBeNull();
    expect(await 请过()).toBe(前 + 1);
  };

  for (const [起名, 起] of [["第一张签收过", () => 发完()], ["标过开通前已发货", () => 标开通前()]] as const) {
    for (const [内容, 到] of [["设备三套", "待备货"], ["设备两套", "待放行"]] as const) {
      it(`${起名} → 两套备好又取消 → 三套没备就取消 → 填回「已备货」→ 再提${内容}：${到}`, async () => {
        await 开(true); await 起(); await 项改({ node: "生产备货" });
        await 销(await 备一张("设备两套"));
        const 三 = await 申请好({ content: "设备三套" });
        expect((await 单(三)).status).toBe("待备货");
        await 销(三);
        expect(await 改({ stockStatus: "已备货" })).toMatchObject({ ok: true });
        const 请过 = async () => (await 通知(生产)).filter((n) => n.title.includes("请备货")).length;
        const 前 = await 请过();
        expect(await 提({ content: 内容 })).toBe(到);
        expect((await 项()).stockStatus).toBe(到 === "待备货" ? null : "已备货");
        expect(await 请过()).toBe(到 === "待备货" ? 前 + 1 : 前);
      });
    }
  }

  // 全表：动作 × 有没有真发过 × 有没有标记。清物流状态和单号只在两样都没有时；财务不同意从来不清
  for (const 动 of ["撤回放行", "取消", "不同意", "退标记"] as const) {
    for (const 发过 of [true, false]) {
      for (const 标 of [true, false]) {
        if (动 === "退标记" && !标) continue;
        // 退标记时标记本身正在撤掉，只看有没有真发过
        const 清 = 动 !== "不同意" && !发过 && (动 === "退标记" || !标);
        it(`${动}｜真发过=${发过}｜标记=${标}：物流和单号${清 ? "清掉" : "不动"}`, async () => {
          await 开(true);
          if (标) await 标开通前();
          if (发过) await 发完();
          await 项改({ node: "生产备货", logisticsStatus: "已签收", trackingNo: "T-货" });
          const id = await 备一张("设备两套");
          if (动 === "撤回放行" || 动 === "取消") await 办成(放行(id));
          const 前 = await 货位();
          expect(前).toMatchObject({ logisticsStatus: "已签收", trackingNo: "T-货" });
          if (动 === "撤回放行") expect((await 撤(id)).ok).toBe(true);
          if (动 === "取消") expect((await 销(id)).ok).toBe(true);
          if (动 === "不同意") await 办成(放行(id, { verdict: "不同意", reason: "缓一缓" }));
          if (动 === "退标记") expect((await 退标()).ok).toBe(true);
          expect(await 货位()).toEqual(清 ? { node: "生产备货", logisticsStatus: null, trackingNo: null } : 前);
        });
      }
    }
  }

  for (const 第三张 of ["待备货", "已备好", "待放行", "不同意", "放行后取消"] as const) {
    it(`标记 → 第二张签收 → 第三张${第三张} → 退标记：项目不退、物流和单号留着`, async () => {
      await 开(true); await 标开通前(); await 发完();
      const id = await 申请好({ content: "设备两套" });
      if (第三张 !== "待备货") await 办成(备好(id));
      if (第三张 === "已备好") expect((await 撤(id)).ok).toBe(true);
      if (第三张 === "不同意") await 办成(放行(id, { verdict: "不同意", reason: "缓一缓" }));
      if (第三张 === "放行后取消") { await 办成(放行(id)); expect((await 销(id)).ok).toBe(true); }
      const 前 = await 货位();
      expect(前.node).not.toBe("生产备货");
      expect(前.logisticsStatus).toBe("已签收");
      expect((await 退标()).ok).toBe(true);
      expect(await 货位()).toEqual(前);
    });
  }

  // 末轮审查必改 1：改货退回重备以后，不许认到更早那张备过的单
  for (const [起名, 起] of [["第一张签收过", () => 发完()], ["标过开通前已发货", () => 标开通前()]] as const) {
    it(`必改 1｜${起名} → 两套备好取消 → 三套备好改四套取消 → 填回「已备货」→ 再提两套：重新备货`, async () => {
      await 开(true); await 起(); await 项改({ node: "生产备货" });
      await 销(await 备一张("设备两套"));
      const 三 = await 备一张("设备三套");
      await 办成(以(销售, () => 货.改发货申请(销售, 三, 表单({ content: "设备四套" }), T1)));
      await 销(三);
      await 办成(改({ stockStatus: "已备货" }));
      await 应重备("设备两套");
    });
  }
  it("必改 2｜空内容单先备好 → 取消 → 提两套直接待放行 → 改三套：重新备货", async () => {
    await 开(true); await 走进备货();
    const 空 = await 看全部(() => prisma.entShipment.findFirstOrThrow());
    await 办成(备好(空.id));
    await 办成(销(空.id));
    const r = await 申请(销售, { content: "设备两套" });
    if (!r.ok) throw new Error(r.error);
    expect((await 单(r.id)).status).toBe("待放行");
    const 前 = await 请过();
    await 办成(以(销售, () => 货.改发货申请(销售, r.id, 表单({ content: "设备三套" }), T1)));
    expect((await 单(r.id)).status).toBe("待备货");
    expect((await 项()).stockStatus).toBeNull();
    expect(await 请过()).toBe(前 + 1);
  });
  it("备好以后标「开通前已发货」：原来备的那份作废", async () => {
    await 开(true); await 老单启用();
    await 销(await 备一张("设备两套"));
    await 办成(以(销售, () => 货.开通前已发货(销售, 项目id, undefined, T0)));
    await 应重备("设备两套");
  });
  it("人手清掉「已备货」再填回：原来备的那份作废", async () => {
    await 开(true); await 发完(); await 项改({ node: "生产备货" });
    // 有在走的单时才清得掉（发过货、没有在走的单，系统本来就不许改这一格）
    const id = await 备一张("设备两套");
    await 办成(管改({ stockStatus: "生产中" }));
    await 销(id);
    await 办成(管改({ stockStatus: "已备货" }));
    await 应重备("设备两套");
  });
  it("关着：人手改备货状态一条记录也不写", async () => {
    await 开(false);
    await 办成(改({ stockStatus: "已备货" }));
    await 办成(改({ stockStatus: "生产中" }));
    expect(await 看全部(() => prisma.auditLog.count({ where: { action: { startsWith: "shipment" } } }))).toBe(0);
  });

  // 末轮审查建议 1
  const 改过话 = "物流状态在放行后改过，没有退回，请核对";
  for (const [名, 撤法] of [["撤回", (id: string) => 撤(id)], ["取消", (id: string) => 销(id)]] as const) {
    it(`第一张签收过、第二张放行后手改运输中和单号再${名}：手改的保留，回话和通知请核对`, async () => {
      await 开(true); await 发完();
      const id = await 备一张("设备两套");
      await 办成(放行(id));
      await 办成(改({ logisticsStatus: "运输中", trackingNo: "T-手" }));
      expect(await 撤法(id)).toMatchObject({ ok: true, 提示: 改过话 });
      expect(await 项()).toMatchObject({ logisticsStatus: "运输中", trackingNo: "T-手" });
      expect((await 通知(销售)).filter((n) => n.title.includes(改过话))).toHaveLength(1);
    });
    it(`第一批签收和单号是第二张放行后才补的，再${名}：补的不退掉`, async () => {
      await 开(true); await 标开通前();
      await 项改({ node: "生产备货", logisticsStatus: "运输中", trackingNo: null });
      const id = await 备一张("设备两套");
      await 办成(放行(id));
      await 办成(改({ logisticsStatus: "已签收", trackingNo: "T-补" }));
      expect(await 撤法(id)).toMatchObject({ ok: true, 提示: 改过话 });
      expect(await 项()).toMatchObject({ logisticsStatus: "已签收", trackingNo: "T-补" });
    });
    it(`放行后物流没人动过再${名}：照旧，不提示`, async () => {
      await 开(true); await 发完();
      const 前 = await 货位();
      const id = await 备一张("设备两套");
      await 办成(放行(id));
      const r = await 撤法(id);
      expect(r).toEqual({ ok: true });
      expect(await 项()).toMatchObject({ logisticsStatus: 前.logisticsStatus, trackingNo: 前.trackingNo });
      expect((await 通知(销售)).filter((n) => n.title.includes(改过话))).toHaveLength(0);
    });
  }

  // 整表：动作 × 有没有记录 × 有没有发过 × 有没有标过。每格：[单子状态, 项目「已备货」, 多通知生产几条]
  type 格 = [string, string | null, number];
  const 放: 格 = ["待放行", "已备货", 0], 备: 格 = ["待备货", null, 1];
  const 动作们 = ["提一样的", "提别的", "再提", "改货", "改地址", "走进生产备货"] as const;
  const 应是 = (动: (typeof 动作们)[number], 记: boolean, 发过: boolean, 标: boolean): 格 => {
    // 发过的项目走进生产备货不建单，什么都不动
    if (动 === "走进生产备货") return 发过 ? ["不建单", "已备货", 0] : 记 || 标 ? 备 : ["已备好", "已备货", 0];
    if (记) return 动 === "提别的" || 动 === "改货" ? 备 : 放;
    if (发过 || 标) return 备;
    // 开通前就备好、从没记过：没提过单直接放；有单的只有改了货才重备
    return 动 === "改货" ? 备 : 放;
  };
  for (const 动 of 动作们) for (const 记 of [true, false]) for (const 发过 of [true, false]) for (const 标 of [true, false]) {
    const 要 = 应是(动, 记, 发过, 标);
    it(`整表｜${动}｜记录=${记}｜发过=${发过}｜标过=${标} → ${要.join("/")}`, async () => {
      await 开(true);
      if (标) await 标开通前();
      if (发过) { await 项改({ node: "生产备货" }); await 发完(); }
      await 项改({ node: "生产备货" });
      let id = "";
      const 单上办 = 动 === "再提" || 动 === "改货" || 动 === "改地址";
      if (记) {
        await 销(await 备一张("设备两套"));
        if (单上办) id = await 备一张("设备两套");
      } else if (单上办) {
        id = await 备一张("设备两套");
        await 办成(管改({ stockStatus: "生产中" }));
        await 项改({ stockStatus: "已备货" });
      } else await 项改({ stockStatus: "已备货" });
      if (动 === "再提") await 办成(撤(id));
      const 单数 = await prisma.entShipment.count();
      const 前 = await 请过();
      if (动 === "提一样的" || 动 === "提别的") {
        const r = await 申请(销售, { content: 动 === "提一样的" ? "设备两套" : "设备三套" });
        if (!r.ok) throw new Error(r.error);
        id = r.id;
      }
      if (动 === "再提") await 办成(晚再提(id));
      if (动 === "改货") await 办成(以(销售, () => 货.改发货申请(销售, id, 表单({ content: "设备三套" }), T1)));
      if (动 === "改地址") await 办成(以(销售, () => 货.改发货申请(销售, id, 表单({ content: "设备两套", address: "另一个编造地址" }), T1)));
      if (动 === "走进生产备货") {
        await 走进备货();
        id = (await prisma.entShipment.count()) > 单数 ? (await 看全部(() => prisma.entShipment.findFirstOrThrow({ orderBy: { seq: "desc" } }))).id : "";
      }
      const 实: 格 = [id ? (await 单(id)).status : "不建单", (await 项()).stockStatus, (await 请过()) - 前];
      expect(实).toEqual(要);
    });
  }
});
