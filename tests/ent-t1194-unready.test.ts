/**
 * T-1194 生产点错「货已备好」当场撤销：情况表一格一条。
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
import { 撤销备好, 撤备话 } from "@/lib/project/finance-board/shipment-unready";
import { 内容版本 } from "@/lib/project/finance-board/content-version";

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

// ---------------------------------------------------------------- 撤销备好
const 过 = (ms: number) => new Date(T0.getTime() + ms);
/** 版本在点备好前取（撤销条带的就是这一版） */
const 点备好 = async (id: string, at = T0) => { const v = await 版(id); expect((await 以(生产, () => 货.货已备好(生产, id, v, at))).ok).toBe(true); return v; };
const 撤 = (id: string, v: string, u: 人 = 生产, ms = 1000) => 以(u, () => 撤销备好(u, id, v, 过(ms)));
const 通知们 = (u: 人, 含: string) => prisma.entNotice.findMany({ where: { userId: u.id, title: { contains: 含 } } });
const 日志 = async () => (await 看全部(() => prisma.auditLog.findMany({ where: { action: "shipment", entityId: 项目id }, select: { summary: true } }))).map((x) => x.summary);
const 撤过几次 = async () => (await 日志()).filter((s) => s.includes("撤销了货已备好")).length;
/** 只申请、还没备好的单 */
const 待备 = async () => { await 开(true); return 申请好(); };
const 没撤动 = async (id: string, status: string) => {
  expect(await 单(id)).toMatchObject({ status, readyById: 生产.id });
  expect((await 项()).stockStatus).toBe("已备货");
  expect(await 撤过几次()).toBe(0);
  expect(await 通知们(销售, "备货撤回了")).toHaveLength(0);
};

describe("撤销货已备好", () => {
  it("点错马上撤：回到待备货，备货状态、备好人和时刻还原，记一条操作、告诉负责人", async () => {
    const id = await 待备();
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { stockStatus: "备货中" } }));
    const v = await 点备好(id);
    expect((await 项()).stockStatus).toBe("已备货");
    expect(await 撤(id, v)).toEqual({ ok: true });
    expect(await 单(id)).toMatchObject({ status: "待备货", readyById: null, readyAt: null });
    expect((await 项()).stockStatus).toBe("备货中");
    expect(await 撤过几次()).toBe(1);
    expect((await 通知们(销售, "备货撤回了")).map((n) => n.title)).toEqual(["项目「编造项目甲」备货撤回了，货还没好"]);
  });

  it("撤完再点备好：照常，通知照发一次", async () => {
    const id = await 待备();
    expect(await 撤(id, await 点备好(id))).toEqual({ ok: true });
    const [好, 问] = [(await 通知们(销售, "的货备好了")).length, (await 通知们(财务, "等财务放行发货")).length];
    await 点备好(id, 过(2000));
    expect(await 单(id)).toMatchObject({ status: "待放行", readyById: 生产.id });
    expect((await 项()).stockStatus).toBe("已备货");
    expect((await 通知们(销售, "的货备好了")).length).toBe(好 + 1);
    expect((await 通知们(财务, "等财务放行发货")).length).toBe(问 + 1);
  });

  it("自动送了财务、还没放行：能撤，财务那条消掉", async () => {
    const id = await 待备();
    const v = await 点备好(id);
    expect((await 单(id)).status).toBe("待放行");
    expect((await 通知们(财务, "等财务放行发货")).map((n) => n.readAt)).toEqual([null]);
    expect(await 撤(id, v)).toEqual({ ok: true });
    expect((await 单(id)).status).toBe("待备货");
    expect((await 通知们(财务, "等财务放行发货")).filter((n) => !n.readAt)).toHaveLength(0);
  });

  it("财务已放行、已安排、已发货：撤不了，说清找财务", async () => {
    const id = await 待备();
    const v = await 点备好(id);
    expect(await 放行(id)).toEqual({ ok: true });
    expect(await 撤(id, v)).toEqual({ ok: false, error: 撤备话.放行了 });
    await 没撤动(id, "已放行");
    expect(await 以(发运, () => 货.安排发运(发运, id, { pickupAt: `${北京日(T0)}T09:00`, trackingNo: "T-1" }, T0))).toEqual({ ok: true });
    expect(await 撤(id, v)).toEqual({ ok: false, error: 撤备话.放行了 });
    await 没撤动(id, "已安排");
    expect(await 以(发运, () => 货.点已发货(发运, id, {}, T0))).toEqual({ ok: true });
    expect(await 撤(id, v)).toEqual({ ok: false, error: 撤备话.放行了 });
    await 没撤动(id, "已发货");
  });

  it("财务点了不同意以后：撤不了，说去发货单上看原因", async () => {
    const id = await 待备();
    const v = await 点备好(id);
    expect(await 放行(id, { verdict: "不同意", reason: "缓一缓" })).toEqual({ ok: true });
    expect(await 撤(id, v)).toEqual({ ok: false, error: "财务已经处理过了，在发货单上看原因" });
    await 没撤动(id, "不同意");
  });

  it("点完后负责人改了发货内容：撤不了，说内容改过", async () => {
    const id = await 待备();
    const v = await 点备好(id);
    expect((await 以(销售, () => 货.改发货申请(销售, id, 表单({ address: "编造地址二" }), 过(500)))).ok).toBe(true);
    const 前 = await 单(id);
    expect(await 撤(id, v)).toEqual({ ok: false, error: "内容刚改过，刷新再看" });
    expect(await 单(id)).toEqual(前);
    expect(await 撤过几次()).toBe(0);
  });

  it("别的生产同事撤不了；系统管理员可以，记代办", async () => {
    const 同事 = await 造人("p2", "测试生产乙", "SALES", "admin");
    await setSetting(指定人键, { 生产: [生产.id, 同事.id], 发运: [发运.id] });
    刷(); 忘掉企业版范围();
    const id = await 待备();
    const v = await 点备好(id);
    expect(await 撤(id, v, 同事)).toEqual({ ok: false, error: 撤备话.只本人 });
    await 没撤动(id, "待放行");
    expect(await 撤(id, v, 管)).toEqual({ ok: true });
    expect((await 单(id)).status).toBe("待备货");
    expect((await 日志()).filter((s) => s.includes("撤销了货已备好（系统管理员代办）"))).toHaveLength(1);
  });

  it("撤销和财务放行撞上：放行先到，撤销说清", async () => {
    const id = await 待备();
    const v = await 点备好(id);
    写前.fn = async () => { expect(await 放行(id)).toEqual({ ok: true }); mocks.user = { ...生产 }; };
    expect(await 撤(id, v)).toEqual({ ok: false, error: 撤备话.放行了 });
    await 没撤动(id, "已放行");
  });

  it("撤销和财务放行撞上：撤销先到，放行那边说被处理过了", async () => {
    const id = await 待备();
    const v = await 点备好(id);
    写前.fn = async () => { expect(await 撤(id, v)).toEqual({ ok: true }); mocks.user = { ...财务 }; };
    expect((await 放行(id)).ok).toBe(false);
    expect(await 单(id)).toMatchObject({ status: "待备货", readyById: null });
    expect((await 项()).stockStatus).toBeNull();
  });

  it("连点两次、断网重发：只撤一次，两次都不报错", async () => {
    const id = await 待备();
    const v = await 点备好(id);
    写前.fn = async () => { expect(await 撤(id, v)).toEqual({ ok: true }); mocks.user = { ...生产 }; };
    expect(await 撤(id, v, 生产, 1001)).toEqual({ ok: true });
    expect(await 撤(id, v, 生产, 1002)).toEqual({ ok: true });
    expect(await 撤过几次()).toBe(1);
    expect(await 通知们(销售, "备货撤回了")).toHaveLength(1);
  });

  it("正在「以他人视角看」：撤不了，什么都不写", async () => {
    const id = await 待备();
    const v = await 点备好(id);
    看别人.on = true;
    expect(await 撤(id, v)).toEqual({ ok: false, error: "切换视图时不能撤销" });
    看别人.on = false;
    await 没撤动(id, "待放行");
  });
});
