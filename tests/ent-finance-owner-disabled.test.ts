/**
 * T-1215 丙-G2：项目负责人账号停用了，发货、财务的项目通知改发停用前的直属上级，正文写明原负责人已停用；归属不动。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
/** 插在「查完再写」中间：动作在事务外读完、进财务写段之前跑一次 */
const 写前 = vi.hoisted(() => ({ fn: null as null | (() => Promise<unknown>) }));
vi.mock("@/packs/finance/lib/board/write", async (orig) => {
  const m = await orig<typeof import("@/packs/finance/lib/board/write")>();
  return { ...m, 按身份写: async (...a: Parameters<typeof m.按身份写>) => { const f = 写前.fn; 写前.fn = null; await f?.(); return m.按身份写(...a); } };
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
import { 备货只能点话, 没放行物流话, 没放行推进话 } from "@/packs/finance/lib/board/shipment-gate";
import { 改项目节点 } from "@/lib/biz-core/node-write";
import { 岗位发货单们 } from "@/packs/finance/lib/board/shipment-read";
import { 读组织 } from "@/lib/biz-core/org";
import { 通知到账 } from "@/packs/finance/lib/board/proof-extra";
import { 汇率改好通知, 底价填好通知 } from "@/packs/finance/lib/board/price-ask";
import { 财务提醒扫一遍 } from "@/packs/finance/lib/board/due-remind";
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
  主管 = await 造人("m1", "测试主管", "SALES", "sales_mgr");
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


const 停用 = (u: 人) => prisma.user.update({ where: { id: u.id }, data: { active: false } });
const 挂上级 = () => prisma.entMember.update({ where: { userId: 销售.id }, data: { managerId: 主管.id } });
const 注 = "原负责人测试销售甲已停用。";

describe("负责人停用了，项目通知发给谁", () => {
  const 走 = async () => {
    await 开(true);
    await 挂上级();
    const id = await 申请好();
    await 停用(销售);
    刷(); 忘掉企业版范围(); await 载入能力开关();
    expect(await 备好(id)).toEqual({ ok: true });
    await 通知到账(财务.id, 项目id, "编造到账");
    const p = await 项();
    await 汇率改好通知(财务, p, T0);
    await 底价填好通知(财务, p, T0);
  };
  const 四种 = ["的货备好了", "有一笔回款记上了", "比价用汇率改好了，可以再试一次", "参考底价填好了，可以往下走"];
  const 收到 = async (u: 人) => (await 通知(u)).filter((n) => n.title.startsWith("项目「编造项目甲」") && 四种.some((s) => n.title.endsWith(s)));

  it("发给停用前的直属上级，正文写明；停用账号一条不收，归属不动", async () => {
    await 走();
    expect(await 收到(销售)).toEqual([]);
    const 们 = await 收到(主管);
    expect(们.length).toBe(4);
    for (const n of 们) { expect(n.body.startsWith(注)).toBe(true); expect(n.link!.split("?")[0]).toBe(`/projects/${项目id}`); }
    expect((await 项()).ownerId).toBe(销售.id);
  });

  it("直属上级也停用：照现有规则给系统管理员", async () => {
    await 停用(主管);
    await 走();
    expect(await 收到(销售)).toEqual([]);
    expect(await 收到(主管)).toEqual([]);
    expect((await 收到(管)).filter((n) => n.body.startsWith(注)).length).toBe(4);
  });

  it("负责人在职：照旧发本人，上级不收，正文不带那句", async () => {
    await 开(true);
    await 挂上级();
    await 通知到账(财务.id, 项目id, "编造到账");
    expect((await 收到(销售)).map((n) => n.body)).toEqual(["请到项目页查看。"]);
    expect(await 收到(主管)).toEqual([]);
  });

  it("款项到期提醒：代收的人正文写明原负责人已停用", async () => {
    await 开(true);
    await 挂上级();
    await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 1, name: "尾款", amount: 100, currency: "CNY", dueAt: T0, source: "手填", triggerEvent: "签约" } });
    await 停用(销售);
    刷(); 忘掉企业版范围(); await 载入能力开关();
    await 财务提醒扫一遍(new Date(`${北京日(T0)}T10:00:00+08:00`));
    const 们 = await prisma.entNotice.findMany({ where: { userId: 主管.id, dedupeKey: { startsWith: "dueitem:fin:due:" } } });
    expect(们.length).toBe(1);
    expect(们[0].body.startsWith(注)).toBe(true);
    expect(await prisma.entNotice.count({ where: { userId: 销售.id, dedupeKey: { startsWith: "dueitem:fin:" } } })).toBe(0);
  });

  const 先发到期 = async () => {
    await 开(true);
    await 挂上级();
    await prisma.entShipment.create({ data: { projectId: 项目id, seq: 1, status: "已放行", verdict: "先发", promisedPayAt: T0, content: "设备一套", address: "编造地址", expectedAt: T0, method: "叫车", receiverName: "收货甲", receiverPhone: "13800000009", requestedById: 销售.id } });
  };
  const 扫 = async (u: 人) => {
    await 财务提醒扫一遍(new Date(`${北京日(T0)}T10:00:00+08:00`));
    return prisma.entNotice.findMany({ where: { userId: u.id, dedupeKey: { startsWith: "dueitem:fin:promise:" } } });
  };

  it("说好付款日到了、负责人停用：上级收到，正文以停用那句开头", async () => {
    await 先发到期();
    await 停用(销售);
    刷(); 忘掉企业版范围(); await 载入能力开关();
    const 们 = await 扫(主管);
    expect(们.length).toBe(1);
    expect(们[0].body.startsWith(注)).toBe(true);
  });

  it("说好付款日到了、负责人在职：正文不带那句", async () => {
    await 先发到期();
    const 们 = await 扫(销售);
    expect(们.length).toBe(1);
    expect(们[0].body.startsWith("约定付款日")).toBe(true);
  });
});
