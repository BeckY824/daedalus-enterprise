/**
 * T-1879 「已签收」点错撤回：情况表一格一条。
 */
import { 去编号 } from "./helpers/strip-ids";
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
/** 撤签收在事务外读完之后插一次 */
const 读后 = vi.hoisted(() => ({ fn: null as null | (() => Promise<unknown>) }));
vi.mock("@/packs/finance/lib/board/shipment-db", async (orig) => {
  const m = await orig<typeof import("@/packs/finance/lib/board/shipment-db")>();
  return { ...m, 单开头: async (...a: Parameters<typeof m.单开头>) => { const r = await m.单开头(...a); const f = 读后.fn; 读后.fn = null; await f?.(); return r; } };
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
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import * as 货 from "@/packs/finance/lib/board/shipment-db";
import { 撤销已签收, 撤签话 } from "@/packs/finance/lib/board/shipment-unsign";
import { 发货话 } from "@/packs/finance/lib/board/shipment-write";
import { 撤销已发货 } from "@/packs/finance/lib/board/shipment-unship";
import { 客户退回 } from "@/packs/finance/lib/board/shipment-return";
import { 已签收物流状态 } from "@/lib/enterprise/dict";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 读组织 } from "@/lib/enterprise/org";
import { 岗位发货单们 } from "@/packs/finance/lib/board/shipment-read";
import { 读发货卡 } from "@/packs/finance/lib/board/shipment-card";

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
afterEach(() => { 看别人.on = false; 读后.fn = null; 写前.fn = null; 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 天 = 86_400_000;
const 名单 = async (ids: string[]) => { await setSetting(指定人键, { 生产: [生产.id], 发运: ids }); 刷(); await 载入能力开关(); };
const 过 = (天数: number) => new Date(T0.getTime() + 天数 * 天);
let 段id: string;
const 到放行 = async () => {
  const id = await 申请好();
  expect((await 备好(id)).ok).toBe(true);
  expect((await 放行(id)).ok).toBe(true);
  return id;
};
const 发 = async (id: string, d = 0) => expect((await 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号" }, 过(d)))).ok).toBe(true);
const 签 = async (id: string, d = 1, u: 人 = 销售) => expect((await 以(u, () => 货.签收(u, id, 过(d)))).ok).toBe(true);
const 撤 = (id: string, u: 人 = 销售, 原因: unknown = "编造原因") => 以(u, () => 撤销已签收(u, id, 原因));
const 段 = () => 看全部(() => prisma.entPaymentStage.findUniqueOrThrow({ where: { id: 段id } }));
const 物流 = async () => (await 项()).logisticsStatus;
const 已签收名 = async () => (await 已签收物流状态(prisma)).现名;
const 改项 = (data: Record<string, unknown>) => 系统写(() => 看全部(() => prisma.project.update({ where: { id: 项目id }, data })));
const 日志 = async () => (await 看全部(() => prisma.auditLog.findMany({ where: { action: "shipment", entityId: 项目id }, select: { summary: true } }))).map((x) => x.summary).filter((s) => s.includes("撤回了已签收"));
const 签好 = async () => { const id = await 到放行(); await 发(id); const 发后 = await 物流(); await 签(id); return { id, 发后 }; };
const 两批签完 = async () => {
  const 一 = await 到放行(); await 发(一);
  const 发后 = await 物流();
  const 二 = await 到放行(); await 发(二);
  await 签(一); await 签(二, 2);
  return { 一, 二, 发后 };
};
const 没撤动 = async (id: string) => {
  expect(await 单(id)).toMatchObject({ status: "已签收", signedById: 销售.id });
  expect(await 日志()).toHaveLength(0);
};
const 卡 = async (u: 人 = 销售) => { const d = await 以(u, () => 读发货卡(u, 项目id)); return d!.单们.map((x) => ({ 可撤签: x.可撤签, 撤签挡: x.撤签挡 })); };

beforeEach(async () => {
  await 开(true);
  await 名单([发运.id]);
  段id = (await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 1, name: "尾款", amount: 100, currency: "CNY", triggerEvent: "签收", days: 10, dayKind: "自然日", source: "手填" } })).id;
});

describe("撤回已签收", () => {
  it("撤了：回已发货，签收人和时间清空，物流退回，记一条带原因的日志；能再签再撤", async () => {
    const { id, 发后 } = await 签好();
    expect(await 物流()).toBe(await 已签收名());
    expect(发后).not.toBe(await 已签收名());
    expect(await 撤(id)).toEqual({ ok: true });
    expect(await 单(id)).toMatchObject({ status: "已发货", signedById: null, signedAt: null, shippedAt: T0 });
    expect(await 物流()).toBe(发后);
    expect(await 日志()).toEqual([expect.stringContaining("撤回了已签收：编造原因")]);
    await 签(id, 3);
    expect(await 撤(id)).toEqual({ ok: true });
    expect(await 物流()).toBe(发后);
  });

  it.each([[""], ["   "], [null]])("原因必填：%j 拒", async (原因) => {
    const { id } = await 签好();
    expect(await 撤(id, 销售, 原因)).toEqual({ ok: false, error: 撤签话.要原因 });
    await 没撤动(id);
  });

  it("签收后手改过物流：不动，给提示", async () => {
    const { id } = await 签好();
    await 改项({ logisticsStatus: "编造状态" });
    expect(await 撤(id)).toEqual({ ok: true, 提示: 撤签话.物流改过 });
    expect(await 物流()).toBe("编造状态");
  });

  it.each([["取消第二批"], ["第二批客户退回"]])("%s时补记的签收也记原值：撤第一批后物流回运输中、无提示", async (走法) => {
    const 一 = await 到放行(); await 发(一);
    const 发后 = await 物流();
    const 二 = await 到放行();
    if (走法 === "第二批客户退回") await 发(二);
    await 签(一);
    expect(await 物流()).not.toBe(await 已签收名());
    const r = await 以(销售, () => (走法 === "取消第二批" ? 货.取消发货(销售, 二, "不发了", 过(2)) : 客户退回(销售, 二, "编造退回", 过(2))));
    expect(r.ok).toBe(true);
    expect(await 物流()).toBe(await 已签收名());
    expect(await 撤(一)).toEqual({ ok: true });
    expect(await 物流()).toBe(发后);
  });

  it("老单没记录：不动物流，给提示", async () => {
    const { id } = await 签好();
    await 系统写(() => 看全部(() => prisma.auditLog.deleteMany({ where: { action: "shipment-signed-before", entityId: 项目id } })));
    expect(await 撤(id)).toEqual({ ok: true, 提示: 撤签话.没记 });
    expect(await 物流()).toBe(await 已签收名());
  });

  it.each([["先撤签收再撤发货"], ["先撤发货再撤签收"]])("签一批、发二批，%s：终态运输中", async (次序) => {
    const 一 = await 到放行(); await 发(一);
    const 发后 = await 物流();
    await 签(一);
    const 二 = await 到放行(); await 发(二, 2);
    const 撤发 = async () => expect((await 以(发运, () => 撤销已发货(发运, 二, 过(3)))).ok).toBe(true);
    if (次序 === "先撤签收再撤发货") { expect(await 撤(一)).toEqual({ ok: true }); await 撤发(); }
    else { await 撤发(); expect(await 撤(一)).toEqual({ ok: true }); }
    expect((await 单(一)).status).toBe("已发货");
    expect(await 物流()).toBe(发后);
  });

  it.each([["一", "二"], ["二", "一"]] as const)("两批连着撤签（先%s后%s）：第二次不误报", async (先, 后) => {
    const 两 = await 两批签完();
    expect(await 撤(两[先])).toEqual({ ok: true });
    expect(await 撤(两[后])).toEqual({ ok: true });
    expect(await 物流()).toBe(两.发后);
  });

  it.each([["先撤签收再撤发货"], ["先撤发货再撤签收"]])("两批签完发第三批，撤第一批签收，%s", async (次序) => {
    const 两 = await 两批签完();
    const 三 = await 到放行(); await 发(三, 3);
    const 撤发 = async () => expect(await 以(发运, () => 撤销已发货(发运, 三, 过(4)))).toEqual({ ok: true });
    if (次序 === "先撤签收再撤发货") { expect(await 撤(两.一)).toEqual({ ok: true }); await 撤发(); }
    else { await 撤发(); expect(await 撤(两.一)).toEqual({ ok: true }); }
    expect((await 单(两.一)).status).toBe("已发货");
    expect(await 物流()).toBe(两.发后);
  });

  it("签一、发签二、发三，撤第二批签收再撤第三批发货", async () => {
    const 一 = await 到放行(); await 发(一); const 发后 = await 物流(); await 签(一);
    const 二 = await 到放行(); await 发(二, 2); await 签(二, 3);
    const 三 = await 到放行(); await 发(三, 4);
    expect(await 撤(二)).toEqual({ ok: true });
    expect(await 以(发运, () => 撤销已发货(发运, 三, 过(5)))).toEqual({ ok: true });
    expect((await 单(二)).status).toBe("已发货");
    expect(await 物流()).toBe(发后);
  });

  const 撤发 = async (id: string, d: number) => 以(发运, () => 撤销已发货(发运, id, 过(d)));
  const 退货 = async (id: string, d: number) => expect((await 以(销售, () => 客户退回(销售, id, "编造退回", 过(d)))).ok).toBe(true);
  it("来回撤13：没手改，两批签完撤一，退回一（自动补记签收），撤二退回运输中、不提示", async () => {
    const 名 = await 已签收名(); const 一 = await 到放行(); await 发(一); const 二 = await 到放行(); await 发(二); await 签(一); await 签(二, 2);
    const 前 = await 撤(一); const 中 = await 物流(); await 退货(一, 3); const 补 = await 物流();
    const r = await 撤(二); expect({ 前, 中, 补, r, 物: await 物流() }).toEqual({ 前: { ok: true }, 中: "运输中", 补: 名, r: { ok: true }, 物: "运输中" });
  });
  it("来回撤9：两批签完撤一，手改派送中、手选已签收，撤二", async () => {
    const 名 = await 已签收名(); const 一 = await 到放行(); await 发(一); const 二 = await 到放行(); await 发(二); await 签(一); await 改项({ logisticsStatus: "编造清关中" }); await 签(二, 2);
    await 撤(一); expect(await 物流()).toBe("编造清关中"); await 改项({ logisticsStatus: "编造派送中" }); await 改项({ logisticsStatus: 名 });
    const r = await 撤(二); expect({ r, 物: await 物流() }).toEqual({ r: { ok: true, 提示: 撤签话.物流改过 }, 物: 名 });
  });
  it("来回撤10：两批签完撤一，手改、手选已签收，再签一再撤一", async () => {
    const 名 = await 已签收名(); const 一 = await 到放行(); await 发(一); const 二 = await 到放行(); await 发(二); await 签(一); await 改项({ logisticsStatus: "编造清关中" }); await 签(二, 2);
    await 撤(一); await 改项({ logisticsStatus: "编造派送中" }); await 改项({ logisticsStatus: 名 }); await 签(一, 3);
    const r = await 撤(一); expect({ r, 物: await 物流() }).toEqual({ r: { ok: true, 提示: 撤签话.物流改过 }, 物: 名 });
  });
  it("来回撤11：老单没记录，签前清关中，误发二撤二，再撤一", async () => {
    const 一 = await 到放行(); await 发(一); await 改项({ logisticsStatus: "编造清关中" }); await 签(一);
    await 系统写(() => 看全部(() => prisma.auditLog.deleteMany({ where: { action: "shipment-signed-before", entityId: 项目id } })));
    const 二 = await 到放行(); await 发(二, 2); await 撤发(二, 3);
    const r = await 撤(一); expect({ r, 物: await 物流() }).not.toEqual({ r: { ok: true }, 物: "运输中" });
    expect(r).toHaveProperty("提示");
  });
  it("来回撤12：签一没记录，签二撤二退二，手选已签收，发三，撤签一，撤三", async () => {
    const 名 = await 已签收名(); const 一 = await 到放行(); await 发(一); const 二 = await 到放行(); await 发(二); await 签(一); await 改项({ logisticsStatus: "编造清关中" }); await 签(二, 2);
    await 撤(二); await 退货(二, 3); await 改项({ logisticsStatus: 名 }); const 三 = await 到放行(); await 发(三, 4); await 撤(一);
    const r = await 撤发(三, 5); expect({ r, 物: await 物流() }).not.toMatchObject({ r: { ok: true }, 物: "编造清关中" });
    expect(r).toHaveProperty("提示");
  });
  it("来回撤1：发签撤签撤发，手选已签收，再误点发货再撤", async () => {
    const 名 = await 已签收名(); const 一 = await 到放行(); await 发(一); await 签(一); await 撤(一); await 撤发(一, 2);
    await 改项({ logisticsStatus: 名 }); await 发(一, 3);
    const r = await 撤发(一, 4); expect({ r, 物: await 物流() }).toEqual({ r: { ok: true }, 物: 名 });
  });
  it("来回撤2：签错撤回后客户退回，手选已签收，发二撤二", async () => {
    const 名 = await 已签收名(); const 一 = await 到放行(); await 发(一); await 签(一); await 撤(一); await 退货(一, 2);
    await 改项({ logisticsStatus: 名 }); const 二 = await 到放行(); await 发(二, 3);
    const r = await 撤发(二, 4); expect({ r, 物: await 物流() }).toEqual({ r: { ok: true }, 物: 名 });
  });
  it("来回撤3：签撤签后手改派送中，再手选已签收再签再撤：不该回到更早的清关中", async () => {
    const 名 = await 已签收名(); const 一 = await 到放行(); await 发(一); await 改项({ logisticsStatus: "编造清关中" }); await 签(一); await 撤(一);
    expect(await 物流()).toBe("编造清关中"); await 改项({ logisticsStatus: "编造派送中" }); await 改项({ logisticsStatus: 名 }); await 签(一, 3);
    const r = await 撤(一); expect({ r, 物: await 物流() }).toEqual({ r: { ok: true, 提示: 撤签话.没记 }, 物: 名 });
  });
  it("来回撤4：签撤签后手选已签收，再签再撤", async () => {
    const 名 = await 已签收名(); const 一 = await 到放行(); await 发(一); await 签(一); await 撤(一);
    await 改项({ logisticsStatus: 名 }); await 签(一, 3);
    const r = await 撤(一); expect({ r, 物: await 物流() }).toEqual({ r: { ok: true, 提示: 撤签话.没记 }, 物: 名 });
  });
  it("来回撤5：签撤签后手改别的，再签再撤：回手改的", async () => {
    const 一 = await 到放行(); await 发(一); await 签(一); await 撤(一); await 改项({ logisticsStatus: "编造派送中" }); await 签(一, 3);
    const r = await 撤(一); expect({ r, 物: await 物流() }).toEqual({ r: { ok: true }, 物: "编造派送中" });
  });
  it("来回撤6：两批签完发三，撤签二，手改，撤三：手改的不动", async () => {
    const 两 = await 两批签完(); const 三 = await 到放行(); await 发(三, 3); await 撤(两.二); await 改项({ logisticsStatus: "编造派送中" });
    const r = await 撤发(三, 4); expect({ r, 物: await 物流() }).toEqual({ r: { ok: true, 提示: 发货话.物流改过 }, 物: "编造派送中" });
  });
  it("来回撤7：两批签完，撤一，手改，撤二：手改的不动", async () => {
    const 两 = await 两批签完(); await 撤(两.一); await 改项({ logisticsStatus: "编造派送中" });
    const r = await 撤(两.二); expect({ r, 物: await 物流() }).toEqual({ r: { ok: true, 提示: 撤签话.物流改过 }, 物: "编造派送中" });
  });
  it("来回撤8：老单没记录：签一发二，撤签一撤发一取消一，撤发二：全没发出，不该无提示停在已签收", async () => {
    const 名 = await 已签收名(); const 一 = await 到放行(); await 发(一); await 签(一);
    await 系统写(() => 看全部(() => prisma.auditLog.deleteMany({ where: { action: "shipment-signed-before", entityId: 项目id } })));
    const 二 = await 到放行(); await 发(二, 2); await 撤(一); expect((await 撤发(一, 3)).ok).toBe(true);
    expect((await 以(销售, () => 货.取消发货(销售, 一, "不发了", 过(3)))).ok).toBe(true);
    const r = await 撤发(二, 4); expect({ r, 物: await 物流() }).not.toEqual({ r: { ok: true }, 物: 名 });
  });

  it.each([["没有别批"], ["别批已退回"]])("手填：项目原来手选已签收，误点发货再撤，%s", async (样) => {
    if (样 === "别批已退回") { const 一 = await 到放行(); await 发(一); expect((await 以(销售, () => 客户退回(销售, 一, "编造退回", 过(1)))).ok).toBe(true); }
    await 改项({ logisticsStatus: await 已签收名() });
    const 二 = await 到放行(); await 发(二, 2);
    const r = await 以(发运, () => 撤销已发货(发运, 二, 过(3)));
    expect({ r, 物: await 物流() }).toEqual({ r: { ok: true }, 物: await 已签收名() });
  });

  it("没记录：一签（删记录）二在路上，发三撤三：给提示，物流不动", async () => {
    const 一 = await 到放行(); await 发(一); await 签(一);
    await 系统写(() => 看全部(() => prisma.auditLog.deleteMany({ where: { action: "shipment-signed-before", entityId: 项目id } })));
    const 三 = await 到放行(); await 发(三, 3);
    expect((await 撤(一)).ok).toBe(true);
    expect(await 以(发运, () => 撤销已发货(发运, 三, 过(4)))).toEqual({ ok: true, 提示: 撤签话.没记 });
    expect(await 物流()).not.toBe(await 已签收名());
  });

  it.each([11, 23, 37, 41, 59, 67, 83, 97, 101, 113, 127, 139, 151, 163, 179, 191])("随机走步 种子 %i", async (种子) => {
    let 种 = 种子;
    const 掷 = (n: number) => (种 = (种 * 48271) % 2147483647) % n;
    const 签名 = await 已签收名(), 初 = await 物流(), 批: string[] = [], 路: string[] = [], 计: Record<string, number> = {}; let 手改了 = false, 提示过 = false, 上物 = 初;
    for (let k = 0; k < 50; k++) {
      const d = 1 + k / 24, 们 = await Promise.all(批.map(单));
      const 停 = 们.every((x) => ["已发货", "已签收", "已取消"].includes(x.status));
      const 能: [string, number][] = [];
      们.forEach((x, i) => {
        if (x.status === "已放行" || x.status === "已安排") { 能.push(["发", i], ["发", i], ["发", i]); if (掷(8) === 0) 能.push(["取消", i]); }
        if (x.status === "已发货" && !x.returnedAt) { 能.push(["签", i], ["签", i]); if (停) 能.push(["撤发", i], ["撤发", i]); if (掷(12) === 0) 能.push(["退回", i]); }
        if (x.status === "已签收" && !x.returnedAt) 能.push(["撤签", i], ["撤签", i]);
      });
      if (停 && 批.length < 7) 能.push(["新", -1], ["新", -1]);
      if (!能.length) break;
      if (掷(6) === 0) 能.push(["手改", -1]);
      const [做, i] = 能[掷(能.length)];
      let r: { ok: boolean; 提示?: string; error?: string } = { ok: true };
      if (做 === "新") { const id = await 申请好(); if ((await 单(id)).status === "待备货") expect((await 备好(id)).ok).toBe(true); const f = await 放行(id); expect(f.ok, `放行 ${路.join(" ")} ${JSON.stringify(f)}`).toBe(true); 批.push(id); }
      else if (做 === "发") await 发(批[i], d);
      else if (做 === "签") await 签(批[i], d);
      else if (做 === "撤签") r = await 撤(批[i]);
      else if (做 === "撤发") r = await 以(发运, () => 撤销已发货(发运, 批[i], 过(d)));
      else if (做 === "手改") { const 路上 = 们.some((x) => x.status === "已发货" && !x.returnedAt); await 改项({ logisticsStatus: 路上 || 掷(2) ? "编造派送中" : 签名 }); 手改了 = true; }
      else if (做 === "退回") r = await 以(销售, () => 客户退回(销售, 批[i], "编造退回", 过(d)));
      else r = await 以(销售, () => 货.取消发货(销售, 批[i], "不发了", 过(d)));
      路.push(`${做}${i < 0 ? 批.length : i + 1}${r.提示 ? `[${r.提示}]` : ""}`);
      计[做] = (计[做] ?? 0) + 1;
      expect(r.ok, `${路.join(" ")} ${r.error}`).toBe(true);
      const 后 = await Promise.all(批.map(单)), 物 = await 物流();
      if (手改了 && r.提示) 提示过 = true; // 夹过手改的：只提示、不乱写，值由人核对
      if (做 === "手改" || 做 === "发") 提示过 = false;
      const 动了 = 物 !== 上物; 上物 = 物;
      if ((!提示过 || 动了) && 后.some((x) => x.status === "已发货" && !x.returnedAt)) expect(物, `在路上 ${路.join(" ")}`).not.toBe(签名);
      if (!手改了 && !后.some((x) => x.shippedAt)) expect(物, `全撤回 ${路.join(" ")}`).toBe(初);
    }
  }, 120000);

  it("有到账冲抵的段：应收日、冲抵、到账都不动，给提示", async () => {
    const { id } = await 签好();
    await 系统写(() => 看全部(async () => {
      const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: 过(2), amount: 40, currency: "CNY", confirmedAt: 过(2) } });
      await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 款.id, stageId: 段id, amount: 40 } });
    }));
    const 账 = () => 看全部(async () => [await prisma.entProjectPayment.findMany({ where: { projectId: 项目id } }), await prisma.entPaymentAlloc.findMany({ where: { stageId: 段id } })]);
    const 前 = await 账(), 前段 = await 段();
    expect(await 撤(id)).toEqual({ ok: true, 提示: 撤签话.应收没动 });
    expect(await 段()).toMatchObject({ eventAt: 前段.eventAt, dueAt: 前段.dueAt });
    expect(await 账()).toEqual(前);
  });

  it("应收日按签收起算：撤了重算成空", async () => {
    const { id } = await 签好();
    expect((await 段()).eventAt).toEqual(过(1));
    expect((await 段()).dueAt).not.toBeNull();
    expect(await 撤(id)).toEqual({ ok: true });
    expect(await 段()).toMatchObject({ eventAt: null, dueAt: null });
  });

  it("手填过应收日：整段不动，给提示", async () => {
    const { id } = await 签好();
    await 系统写(() => 看全部(() => prisma.entPaymentStage.update({ where: { id: 段id }, data: { dueManual: true, dueAt: 过(40) } })));
    expect(await 撤(id)).toEqual({ ok: true, 提示: 撤签话.应收没动 });
    expect(await 段()).toMatchObject({ eventAt: 过(1), dueAt: 过(40) });
  });

  it("项目节点过了物流运输：节点不退，回执说在哪", async () => {
    const { id } = await 签好();
    await 改项({ node: "安装实施" });
    expect(await 撤(id)).toEqual({ ok: true, 提示: 撤签话.节点("安装实施") });
    expect((await 项()).node).toBe("安装实施");
  });

  it.each([
    ["交付结清", { result: "交付结清" }, 撤签话.结清],
    ["不在订单阶段", { phase: "商机", node: "签订合同" }, 撤签话.结束],
    ["标了异常结局", { result: "异常状态" }, 撤签话.结束],
    ["标了丢单", { phase: "商机", result: "丢单" }, 撤签话.结束],
  ])("%s：不给撤，卡上带原话", async (_名, data, 话) => {
    const { id } = await 签好();
    await 改项(data);
    expect(await 撤(id)).toEqual({ ok: false, error: 话 });
    expect(await 卡()).toEqual([{ 可撤签: false, 撤签挡: 话 }]);
    await 没撤动(id);
  });

  it("记了客户退回：不给撤", async () => {
    const { id } = await 签好();
    expect((await 以(销售, () => 客户退回(销售, id, "编造退回"))).ok).toBe(true);
    expect(await 撤(id)).toEqual({ ok: false, error: 撤签话.退货 });
    expect(await 卡()).toEqual([{ 可撤签: false, 撤签挡: 撤签话.退货 }]);
    await 没撤动(id);
  });

  it.each([
    ["刚结清", { result: "交付结清" }, 撤签话.结清],
    ["刚结束", { result: "异常状态" }, 撤签话.结束],
    ["刚转给别人", "转让", 撤签话.谁能撤],
  ] as const)("读完到写之间项目%s：事务里再判一次，不撤", async (_名, data, 话) => {
    const { id } = await 签好();
    读后.fn = () => 改项(data === "转让" ? { ownerId: 别的销售.id } : data);
    expect(await 撤(id)).toEqual({ ok: false, error: 话 });
    await 没撤动(id);
  });

  it("连点两下只成一次", async () => {
    const { id } = await 签好();
    const 回 = await 以(销售, () => Promise.all([撤销已签收(销售, id, "编造原因"), 撤销已签收(销售, id, "编造原因")]));
    expect(回.filter((r) => r.ok)).toHaveLength(1);
    expect(回.find((r) => !r.ok)).toEqual({ ok: false, error: 发货话.处理过 });
    expect(await 撤(id)).toEqual({ ok: false, error: 发货话.处理过 });
    expect(await 日志()).toHaveLength(1);
  });

  it.each([["第一批", "一"], ["最后一批", "二"]] as const)("两批都签了，只撤%s：另一批不动，物流退回", async (_名, k) => {
    const 两 = await 两批签完();
    expect(await 物流()).toBe(await 已签收名());
    expect(await 撤(两[k])).toEqual({ ok: true });
    expect((await 单(两[k])).status).toBe("已发货");
    expect((await 单(两[k === "一" ? "二" : "一"])).status).toBe("已签收");
    expect(await 物流()).toBe(两.发后);
    expect((await 段()).eventAt).toEqual(过(k === "一" ? 2 : 1)); // 起算取还签着的批里最晚的
  });

  it("换了负责人：原来的撤不了，新的能撤", async () => {
    const { id } = await 签好();
    await 改项({ ownerId: 别的销售.id });
    expect(await 撤(id)).toMatchObject({ ok: false });
    await 没撤动(id);
    expect((await 撤(id, 别的销售)).ok).toBe(true);
  });

  it("系统管理员能撤别人的", async () => {
    const { id } = await 签好();
    expect((await 卡(管))[0]).toEqual({ 可撤签: true, 撤签挡: null });
    expect((await 撤(id, 管)).ok).toBe(true);
    expect((await 单(id)).status).toBe("已发货");
  });

  it("进了公海：原负责人撤不了", async () => {
    const { id } = await 签好();
    await 改项({ pooledAt: 过(2) });
    expect((await 撤(id)).ok).toBe(false);
    await 没撤动(id);
  });

  it.each([["主管"], ["财务"], ["别的销售"], ["发运"]])("%s 直接调接口：拒，卡上不出", async (谁) => {
    const u = { 主管, 财务, 别的销售, 发运 }[谁]!;
    const { id } = await 签好();
    expect((await 撤(id, u)).ok).toBe(false);
    await 没撤动(id);
    const d = await 以(u, () => 读发货卡(u, 项目id));
    for (const x of d?.单们 ?? []) expect(x).toMatchObject({ 可撤签: false, 撤签挡: null });
  });

  it("看别人视角：拒", async () => {
    const { id } = await 签好();
    看别人.on = true;
    expect(await 撤(id)).toEqual({ ok: false, error: "切换视图时不能撤销" });
    看别人.on = false;
    await 没撤动(id);
  });

  it("发货卡：负责人能撤时给钮；还没签收不给", async () => {
    const id = await 到放行(); await 发(id);
    expect(await 卡()).toEqual([{ 可撤签: false, 撤签挡: null }]);
    await 签(id);
    expect(await 卡()).toEqual([{ 可撤签: true, 撤签挡: null }]);
  });
});
