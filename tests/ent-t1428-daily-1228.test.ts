/** T-1428：每日检测 12-28 没查过的几格（发票作废重录、换负责人、负责人停用、整单不要了、放行后退款、票与合同额） */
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
import { 改项目, 改节点 } from "@/lib/project/db";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import * as 货 from "@/lib/project/finance-board/shipment-db";
import { 内容版本 } from "@/lib/project/finance-board/content-version";
import { 备货只能点话, 没放行物流话, 没放行推进话 } from "@/lib/project/finance-board/shipment-gate";
import { 改项目节点 } from "@/app/(app)/projects/actions";
import { 岗位发货单们 } from "@/lib/project/finance-board/shipment-read";
import { 读组织 } from "@/lib/enterprise/org";
import { 钱 } from "@/lib/project/finance-board/merge-money";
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
  主管 = await 造人("m1", "测试主管", "SALES", "manager");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  生产 = await 造人("p1", "测试生产甲", "SALES", "admin");
  发运 = await 造人("y1", "测试发运甲", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id], 财务: [财务.id] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY" } })).id;
  刷(); 忘掉企业版范围(); mocks.user = { ...管 };
});
import { 建发票, 作废发票, 确认回款, 撤销回款确认 } from "@/lib/project/proof-db";
import { 存开票意向, 提开票申请, 退回开票申请, 读开票卡, 读待开申请们 } from "@/lib/project/finance-board/invoice-ask-db";
import { 发起变更, 审变更, 传签好件 } from "@/lib/project/finance-board/contract-change-db";
import { 财务提醒扫一遍, 忘掉财务提醒节流 } from "@/lib/project/finance-board/due-remind";

const 天 = 86_400_000;
const 票表 = (补 = {}) => ({ title: "编造抬头公司", taxNo: "91000000TEST", invoiceKind: "专票", taxRate: 13, amount: 5000, currency: "CNY", ...补 });
const 提票 = async (补 = {}, u = 销售) => { await 以(销售, () => 存开票意向(销售, 项目id, "要票", T0)); return 以(u, () => 提开票申请(u, 项目id, 票表(补), T0)); };
const 录 = (no: string, amount: number, askId?: string) => 以(财务, () => 建发票(财务, 项目id, { amount, currency: "CNY", invoiceDate: 北京日(T0), invoiceNo: no, askId } as never));
const 铃 = async (u: 人) => (await 通知(u)).map((n) => `${n.title} ${n.body ?? ""}`);
const 换人 = async () => { const r = await 以(管, () => 改项目(管 as never, 项目id, { ownerId: 别的销售.id })); expect(r).toMatchObject({ ok: true }); };
const 停用 = async () => { await prisma.user.update({ where: { id: 销售.id }, data: { active: false } }); 忘掉企业版范围(); };
const 发出 = async () => {
  const id = await 到待放行();
  expect(await 放行(id)).toMatchObject({ ok: true });
  expect(await 以(发运, async () => 货.安排发运(发运, id, { pickupAt: T0.toISOString(), trackingNo: "TEST001" }, T0))).toMatchObject({ ok: true });
  if ((await 单(id)).status !== "已发货") expect(await 以(发运, () => 货.点已发货(发运, id, { trackingNo: "TEST001" }, T0))).toMatchObject({ ok: true });
  return id;
};
/** 从 T0 往后扫 30 天，凑够工作日 */
const 扫 = async () => { for (let i = 0; i <= 30; i++) { 忘掉财务提醒节流(); await 财务提醒扫一遍(new Date(T0.getTime() + 9 * 3_600_000 + i * 天)); } };

describe("T-1428", () => {
  beforeEach(async () => {
    await 开(true);
    await prisma.entMember.updateMany({ where: { userId: { in: [销售.id, 别的销售.id] } }, data: { line: "内贸" } });
    await prisma.entMember.update({ where: { userId: 销售.id }, data: { managerId: 主管.id } });
    忘掉企业版范围();
  });

  it("1 发票作废后按对的金额重录，已开和申请对得上", async () => {
    const a = await 提票() as { ok: boolean; id: string };
    expect(a).toMatchObject({ ok: true });
    const x = await 录("A1", 500, a.id) as { ok: boolean; id: string };
    expect(x).toMatchObject({ ok: true });
    expect(await 以(财务, () => 作废发票(财务, x.id, "开错了", T0))).toMatchObject({ ok: true });
    const 申 = await 看全部(() => prisma.entInvoiceRequest.findMany());
    console.log("作废后申请", 申.map((r) => r.status));
    expect(申.map((r) => r.status)).toEqual(["待开"]);
    expect(await 录("A1", 5000, a.id)).toMatchObject({ ok: true });
    expect((await 看全部(() => prisma.entInvoiceRequest.findMany())).map((r) => r.status)).toEqual(["已开"]);
    const 票 = await 看全部(() => prisma.entProjectInvoice.findMany({ where: { voidedAt: null } }));
    expect(票.map((i) => Number(i.amount))).toEqual([5000]);
    console.log("开票卡1", JSON.stringify(await 以(销售, () => 读开票卡(销售, 项目id))).slice(0, 700));
  });

  it("2a 待开时换负责人：退回通知新负责人，新的能再提、旧的不能", async () => {
    const a = await 提票() as { id: string };
    await 换人();
    expect(await 以(财务, () => 退回开票申请(财务, a.id, "抬头不对", T0))).toMatchObject({ ok: true });
    console.log("旧铃", await 铃(销售), "新铃", await 铃(别的销售));
    expect((await 铃(别的销售)).join()).toContain("抬头不对");
    expect(await 提票({}, 别的销售)).toMatchObject({ ok: true });
    expect((await 看全部(() => prisma.entInvoiceRequest.findMany({ where: { status: "待开" } }))).length).toBe(1);
  });

  it("2b 旧负责人退回后不能再提", async () => {
    const a = await 提票() as { id: string };
    await 换人();
    expect(await 以(财务, () => 退回开票申请(财务, a.id, "抬头不对", T0))).toMatchObject({ ok: true });
    const r = await 以(销售, () => 提开票申请(销售, 项目id, 票表(), T0));
    console.log("旧负责人再提", r);
    expect(r).toMatchObject({ ok: false });
  });

  it("2c 在途换负责人：新的收到没签收提醒、能签收，旧的不能", async () => {
    const id = await 发出();
    await 换人();
    await prisma.entNotice.deleteMany();
    await 扫();
    expect((await 铃(别的销售)).join()).toContain("还没签收");
    console.log("2c条数", (await 铃(别的销售)).filter((t) => t.includes("还没签收")).length);
    expect((await 铃(销售)).join()).not.toContain("还没签收");
    expect(await 以(销售, () => 货.签收(销售, id, T0))).toMatchObject({ ok: false });
    expect(await 以(别的销售, () => 货.签收(别的销售, id, T0))).toEqual({ ok: true });
  });

  it("3a 停用没交接：退回开票的通知写明负责人已停用，交接后新人能提", async () => {
    const a = await 提票() as { id: string };
    await 停用();
    expect(await 以(财务, () => 退回开票申请(财务, a.id, "抬头不对", T0))).toMatchObject({ ok: true });
    console.log("主管铃", await 铃(主管), "管铃", await 铃(管));
    expect([...(await 铃(主管)), ...(await 铃(管))].join()).toContain("已停用");
    await 换人();
    expect(await 以(别的销售, () => 提开票申请(别的销售, 项目id, 票表(), T0))).toMatchObject({ ok: true });
  });

  it("3b 停用没交接：财务不同意发货的通知写明已停用，交接后新人能再提", async () => {
    const id = await 到待放行();
    await 停用();
    await prisma.entNotice.deleteMany();
    expect(await 放行(id, { verdict: "不同意", reason: "款没到" })).toMatchObject({ ok: true });
    console.log("状态", (await 单(id)).status, "主管铃", await 铃(主管), "管铃", await 铃(管));
    expect([...(await 铃(主管)), ...(await 铃(管))].join()).toContain("已停用");
    await 换人();
    expect(await 以(别的销售, () => 货.再提发货(别的销售, id, T0))).toEqual({ ok: true });
  });

  it("3c 停用没交接：没签收提醒写明已停用，交接后新人能签收", async () => {
    const id = await 发出();
    await 停用();
    await prisma.entNotice.deleteMany();
    await 扫();
    const 全 = await prisma.entNotice.findMany();
    console.log("签收提醒", 全.filter((n) => JSON.stringify(n).includes("签收")).map((n) => [n.userId === 销售.id ? "停用人" : n.userId === 主管.id ? "主管" : n.userId === 管.id ? "管" : "别人", n.title, n.body]));
    const 上 = [...(await 铃(主管)), ...(await 铃(管))].join();
    expect(上).toContain("签收");
    expect(上).toContain("已停用");
    await 换人();
    expect(await 以(别的销售, () => 货.签收(别的销售, id, T0))).toEqual({ ok: true });
  });

  const 铃们 = async () => (await prisma.entNotice.findMany()).map((n) => `${名(n.userId)}|${n.title}|${n.body ?? ""}`);
  const 名 = (id: string) => [管, 销售, 别的销售, 主管, 财务, 生产, 发运].find((u) => u.id === id)?.name ?? id;
  const 款 = async (amount: number) => { const p = await prisma.entProjectPayment.create({ data: { projectId: 项目id, amount, currency: "CNY", paidAt: T0, userId: 销售.id } }); expect(await 以(财务, () => 确认回款(财务, p.id, T0, "cash"))).toMatchObject({ ok: true }); return p.id; };

  it("5a 放行后撤销回款确认", async () => {
    await 段(10000, 0);
    const pid = await 款(10000);
    const id = await 到待放行();
    expect(await 放行(id)).toMatchObject({ ok: true });
    await prisma.entNotice.deleteMany();
    const r = await 以(管, () => 撤销回款确认(管, pid, "录错了", T0));
    console.log("5a", JSON.stringify(r), (await 单(id)).status, await 铃们());
    const s = await 以(发运, () => 货.安排发运(发运, id, { pickupAt: T0.toISOString(), trackingNo: "TEST001" }, T0));
    console.log("5a发运", JSON.stringify(s), (await 单(id)).status, await 铃们());
  });

  it("6b 合同减额到低于已开票", async () => {
    const a = await 提票({ amount: 8000 }) as { id: string };
    expect(await 录("C1", 8000, a.id)).toMatchObject({ ok: true });
    await prisma.entNotice.deleteMany();
    const r = await 以(销售, () => 发起变更(销售, 项目id, { kind: "改金额", amount: 6000, currency: "CNY", reason: "减配" })) as { ok: boolean; id: string };
    expect(r).toMatchObject({ ok: true, 提示: [expect.stringContaining("作废重开")] });
    console.log("6b审", JSON.stringify(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" }))));
    console.log("6b签", JSON.stringify(await 以(销售, () => 传签好件(销售, r.id, { amount: 6000, currency: "CNY", 文件: { name: "a.pdf", mime: "application/pdf", 字节: new Uint8Array(Buffer.from("%PDF-1.4 test")) } }))));
    console.log("6b合同额", (await 项()).contractAmount, (await 看全部(() => prisma.entContractChange.findMany())).map((c) => [c.status, c.newAmount]), await 铃们());
    console.log("6b卡", JSON.stringify(await 以(财务, () => 读开票卡(财务, 项目id))).slice(0, 900));
  });
});
