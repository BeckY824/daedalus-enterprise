/**
 * T-1572 乙：结算确认后撤销回款确认，告诉财务和负责人。造数同 ent-t1429-more.test.ts
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
const 罐 = vi.hoisted(() => new Map<string, string>());
/** 发通知出错那一例打开 */
const 坏 = vi.hoisted(() => ({ on: false }));
vi.mock("@/packs/finance/lib/board/owner-notify", async (orig) => {
  const m = await orig<typeof import("@/packs/finance/lib/board/owner-notify")>();
  return { ...m, 发项目通知: (async (...a: Parameters<typeof m.发项目通知>) => { if (坏.on) throw new Error("编造的通知故障"); return m.发项目通知(...a); }) as typeof m.发项目通知 };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: (n: string) => (罐.has(n) ? { name: n, value: 罐.get(n)! } : undefined) }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));

import { prisma } from "@/lib/prisma";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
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
import * as 货 from "@/packs/finance/lib/board/shipment-db";
import { 读组织 } from "@/lib/enterprise/org";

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
  await 开(true);
});


const 成 = (r: { ok: boolean; error?: string }) => { expect(r.error).toBeUndefined(); expect(r.ok).toBe(true); };
const 后 = (n: number) => new Date(T0.getTime() + n * 86_400_000);
const 到账 = (确认于: Date = 后(-1)) => 看全部(() => 系统写(() => prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: T0, amount: 5000, currency: "CNY", confirmedAt: 确认于, confirmedById: 财务.id } })));
const 结算确认 = (固定: boolean) => 看全部(() => 系统写(async () => {
  await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 10000, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: 后(-1), settleConfirmedById: 财务.id } });
  if (固定) await prisma.entCommission.create({ data: { projectId: 项目id, fixedAt: 后(-1) } });
}));
const 撤 = async (pid: string, u: 人 = 管) => { const { 撤销回款确认 } = await import("@/packs/finance/lib/proof-db"); 成(await 以(u, () => 撤销回款确认({ ...u }, pid, "记错了一笔到账", 后(2)))); };
const 通知 = (词: string) => 看全部(() => prisma.entNotice.findMany({ where: { title: { contains: 词 } }, orderBy: { id: "asc" } }));
const 话 = "这单结算已经确认";
const 收 = async () => (await 通知(话)).map((x) => x.userId).sort();
const 两人 = () => [财务.id, 销售.id].sort();

afterEach(() => { 坏.on = false; vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("结算确认后撤销回款确认", () => {
  it("提成已固定：财务、负责人各一条，带提成那句", async () => {
    await 结算确认(true); await 撤((await 到账()).id);
    expect(await 收()).toEqual(两人());
    for (const n of await 通知(话)) { expect(n.body).toContain("提成已固定，不会自己变"); expect(n.title).toContain("编造项目甲"); }
  });
  it("提成没固定：发，不带提成那句", async () => {
    await 结算确认(false); await 撤((await 到账()).id);
    expect(await 收()).toEqual(两人());
    for (const n of await 通知(话)) expect(n.body).not.toContain("提成");
  });
  it("结算没确认：不发", async () => {
    await 撤((await 到账()).id);
    expect(await 收()).toEqual([]);
  });
  it("撤了再确认、再撤：第二次也发", async () => {
    await 结算确认(false); const 款 = await 到账(后(-2)); await 撤(款.id);
    await 看全部(() => 系统写(() => prisma.entProjectPayment.update({ where: { id: 款.id }, data: { confirmedAt: 后(-1), confirmedById: 财务.id } })));
    await 撤(款.id);
    expect((await 收()).length).toBe(4);
  });
  it("同时有放行没发的货：两条都发", async () => {
    const 款 = await 到账(后(-2));
    const id = await 申请好(); 成(await 备好(id)); 成(await 放行(id));
    await 结算确认(false); await 撤(款.id);
    expect(await 收()).toEqual(两人());
    expect((await 通知("到账撤销了确认")).length).toBeGreaterThan(0);
  });
  it("操作人就是负责人：自己不发", async () => {
    await 看全部(() => 系统写(() => prisma.project.update({ where: { id: 项目id }, data: { ownerId: 管.id } })));
    await 结算确认(false); await 撤((await 到账()).id);
    expect(await 收()).toEqual([财务.id]);
  });
  it("操作人在财务名单里：自己不发", async () => {
    await setSetting(可标已开票键, [财务.id, 管.id]); 刷(); await 载入能力开关();
    await 结算确认(false); await 撤((await 到账()).id);
    expect(await 收()).toEqual(两人());
  });
  it("负责人停用：改发代收人", async () => {
    await prisma.user.update({ where: { id: 销售.id }, data: { active: false } }); 刷(); await 载入能力开关(); 忘掉企业版范围();
    await 结算确认(false); await 撤((await 到账()).id);
    expect(await 收()).not.toContain(销售.id);
    expect((await 通知(话)).some((n) => n.userId === 管.id && n.body?.includes("已停用"))).toBe(true);
  });
  it("财务名单为空：负责人照收，走财务收件的兜底告诉管理员", async () => {
    await setSetting(可标已开票键, []); 开票列表财务.delete(财务.id); 刷(); await 载入能力开关();
    await 结算确认(false); await 撤((await 到账()).id);
    expect(await 收()).toEqual([销售.id]);
    expect((await 通知("财务名单里还没有人")).length).toBeGreaterThan(0);
  });
  it("财务板块关着也发", async () => {
    await 开(false);
    await 结算确认(false); await 撤((await 到账()).id);
    expect(await 收()).toContain(销售.id);
    expect(await 收()).toContain(财务.id);
  });
  it("和撤销框同一口径：财务管理关着撤不了、也不发；确认时刻为空的老单照发", async () => {
    await 结算确认(false);
    await 看全部(() => 系统写(() => prisma.project.update({ where: { id: 项目id }, data: { settleConfirmedAt: null } })));
    const 甲 = await 到账(), 乙 = await 到账(后(-2));
    await 写能力开关("finance-mgmt", false);
    const { 撤销回款确认 } = await import("@/packs/finance/lib/proof-db");
    expect((await 以(管, () => 撤销回款确认({ ...管 }, 甲.id, "记错了一笔到账", 后(2)))).ok).toBe(false);
    expect(await 收()).toEqual([]);
    await 开(true);
    await 撤(乙.id);
    expect(await 收()).toEqual(两人());
  });
  it("发通知出错：撤销照样成功", async () => {
    await 结算确认(false); const 款 = await 到账(); 坏.on = true;
    await 撤(款.id);
    expect((await 看全部(() => prisma.entProjectPayment.findUniqueOrThrow({ where: { id: 款.id } }))).confirmedAt).toBeNull();
    expect(await 收()).toEqual([]);
  });
});
