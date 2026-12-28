/**
 * T-1429 放行后只改收货信息 / 到账撤销提醒 / 财务撤回放行：情况表一格一条。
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
/** 客户退回写库走这个口：同样能在写之前插一步 */
vi.mock("@/lib/team-scope", async (orig) => {
  const m = await orig<typeof import("@/lib/team-scope")>();
  return { ...m, 系统写: (async (fn: () => Promise<unknown>) => { const f = 写前.fn; 写前.fn = null; await f?.(); return m.系统写(fn); }) as typeof m.系统写 };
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
import { 撤销已发货, 撤发话 } from "@/lib/project/finance-board/shipment-unship";
import { 内容版本 } from "@/lib/project/finance-board/content-version";
import { 读组织 } from "@/lib/enterprise/org";
import { 岗位发货单们 } from "@/lib/project/finance-board/shipment-read";
import { 读发货卡 } from "@/lib/project/finance-board/shipment-card";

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
const 发 = async (id: string) => { 成(await 备好(id)); 成(await 放行(id)); 成(await 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号1" }, T0))); };
const 发一张 = async () => { const id = await 申请好(); await 发(id); return id; };
/** 动钱和节点的那几项：退回、补发前后都不该变 */
const 后 = (n: number) => new Date(T0.getTime() + n * 86_400_000);
const 发于 = async (t: Date) => { const id = await 申请好(); 成(await 备好(id)); 成(await 放行(id)); 成(await 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号" + t.getTime() }, t))); return id; };
const 卡 = (u: 人 = 销售) => 以(u, () => 读发货卡(u as never, 项目id));

/** 现取：在没改的源码上跑时，每格红在自己身上 */
const 财务撤 = async (id: string, 原因 = "钱没到齐", u: 人 = 财务) => 以(u, () => 货.财务撤回放行(u, id, 原因, 后(1)));
const 改 = (id: string, 补: Record<string, unknown>, u: 人 = 销售) => 以(u, () => 货.改发货申请(u, id, 表单(补), 后(1)));
const 放行好 = async () => { const id = await 申请好(); 成(await 备好(id)); 成(await 放行(id)); return id; };
const 通知 = (前缀: string) => 看全部(() => prisma.entNotice.findMany({ where: { OR: [{ title: { contains: 前缀 } }] }, orderBy: { id: "asc" } }));
const 收人 = async (词: string) => (await 通知(词)).map((x) => x.userId).sort();
const 到账 = (确认于: Date) => 看全部(() => 系统写(() => prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: T0, amount: 5000, currency: "CNY", confirmedAt: 确认于, confirmedById: 财务.id } })));
const 撤到账 = async (pid: string) => { const { 撤销回款确认 } = await import("@/lib/project/proof-db"); 成(await 以(管, () => 撤销回款确认({ ...管 }, pid, "记错了一笔到账", 后(2)))); };
const 撤账话 = "到账撤销了确认";

describe("放行后只改收货信息", () => {
  it("已放行只改地址电话：状态、结论不动，发运一条，日志和通知没号码", async () => {
    const id = await 放行好(); const 前 = await 单(id);
    成(await 改(id, { address: "编造新地址", receiverPhone: "13900000002" }));
    expect(await 单(id)).toMatchObject({ status: "已放行", verdict: 前.verdict, verdictAt: 前.verdictAt, address: "编造新地址", receiverPhone: "13900000002" });
    expect(await 收人("的收货信息改了")).toEqual([发运.id]);
    expect(JSON.stringify(await 看全部(() => prisma.auditLog.findMany({ where: { entityId: 项目id } })))).not.toContain("13900000002");
    成(await 改(id, { address: "编造新地址", receiverPhone: "13900000002" }));
    expect((await 通知("的收货信息改了")).length).toBe(1);
  });
  it("同时改了货：拒，什么都不写", async () => {
    const id = await 放行好(); const 前 = await 单(id);
    expect(await 改(id, { address: "编造新地址", content: "别的设备" })).toMatchObject({ error: expect.stringContaining("只能改收货地址") });
    expect(await 单(id)).toEqual(前);
    expect(await 通知("的收货信息改了")).toEqual([]);
  });
});

describe("财务撤回放行", () => {
  it("业务角色只读的财务撤回已放行：回已备好，节点退回，三方收到", async () => {
    expect((await 看全部(() => prisma.entMember.findFirstOrThrow({ where: { userId: 财务.id } }))).bizRole).toBe("admin");
    await setSetting("orgRules", { 节点推进: { 开: true, 必填: { 生产备货: ["已备货"], 物流运输: ["已签收"] }, 生效时刻: new Date(1).toISOString(), 范围: "全部" } }); 刷(); await 载入能力开关();
    const id = await 申请好(); 成(await 备好(id));
    const 前节点 = (await 项()).node;
    成(await 放行(id));
    expect((await 项()).node).not.toBe(前节点);
    成(await 财务撤(id));
    expect(await 单(id)).toMatchObject({ status: "已备好", verdict: null, withdrawnById: 财务.id, withdrawReason: "钱没到齐" });
    expect((await 项()).node).toBe(前节点);
    expect(await 收人("的发货撤回了")).toEqual([生产.id, 发运.id].sort());
    expect(await 收人("财务撤回了")).toEqual([销售.id]);
  });
});

describe("到账撤销提醒", () => {
  it("撤放行前确认的到账：财务、负责人各一条，单子不动、仍能发货", async () => {
    const 款 = await 到账(后(-1)); const id = await 放行好();
    await 撤到账(款.id);
    expect(await 收人(撤账话)).toEqual([财务.id, 销售.id].sort());
    expect((await 单(id)).status).toBe("已放行");
    成(await 以(发运, () => 货.点已发货(发运, id, { trackingNo: "编造单号9" }, 后(3))));
  });
  it("撤放行后才确认的到账：不发", async () => {
    await 放行好(); const 款 = await 到账(后(1));
    await 撤到账(款.id);
    expect(await 通知(撤账话)).toEqual([]);
  });
});

describe("安排人为空", () => {
  it("已安排但没记安排人：发运安排不报别人安排过了", async () => {
    const id = await 放行好();
    await 看全部(() => 系统写(() => prisma.entShipment.update({ where: { id }, data: { status: "已安排", arrangedById: null } })));
    成(await 以(发运, () => 货.安排发运(发运, id, { pickupAt: `${北京日(T0)}T09:00`, trackingNo: "编造单号2" }, 后(1))));
  });
});
