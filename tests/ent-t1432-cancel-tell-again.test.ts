/**
 * T-1432 订单取消 / 丢单后告诉该办的人：生产、发运先停；开票比留下的多告财务；要退的钱告负责人。数据都是编的，时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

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
import { 看全部 } from "@/lib/team-scope";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import * as 货 from "@/packs/finance/lib/board/shipment-db";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 改项目节点 } from "@/app/(app)/projects/actions";
import { 建发票, 改发票, 作废发票, 确认回款 } from "@/packs/finance/lib/proof-db";
import * as 退动 from "@/packs/finance/ui/projects/id/finance/refund-actions";
import * as 平台 from "@/packs/finance/ui/projects/id/finance/platform-actions";
import { 取消后对一下 } from "@/packs/finance/lib/board/cancel-tell";
import { 执行项目合并 } from "@/lib/enterprise/project-merge";
import { 改项目 as 导入改项目, 读项目 } from "@/lib/enterprise-import/project-target";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 财二: 人, 生产: 人, 发运: 人, 项目id = "", 客户id = "";
const T0 = new Date(1_900_000_000_000);
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };
const 新项目 = async (名: string, 补: Record<string, unknown> = {}) => (await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY", ...补 } })).id;

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 财二 = await 造人("fin2", "SALES", "admin");
  生产 = await 造人("p1", "SALES", "admin"); 发运 = await 造人("y1", "SALES", "sales");
  开票列表财务.add(财务.id); 开票列表财务.add(财二.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id, 财二.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = await 新项目("编造订单甲");
  await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "纠纷取消", sort: 0 } });
  忘掉企业版范围();
  await 开(true);
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await 记启用时间(new Date(0));
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); 开票列表财务.delete(财二.id); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await prisma.$disconnect(); });

const 节点 = { phase: "订单", node: "生产备货" } as const;
const 取消 = async (id = 项目id) => expect(await 以(销售, () => 改项目节点(id, { ...节点, result: "异常状态" }, { categoryId: "dispute-cancel", 备注: "编造原因" }))).toMatchObject({ ok: true });
const 改回 = async () => expect(await 以(销售, () => 改项目节点(项目id, { ...节点, result: null }))).toMatchObject({ ok: true });
const 版 = async (id: string) => 内容版本(await 看全部(() => prisma.entShipment.findUniqueOrThrow({ where: { id } })));
const 申请 = async () => {
  const r = await 以(销售, () => 货.需要发货(销售, 项目id, { expectedDay: 北京日(T0), method: "叫车", address: "编造地址", receiverName: "收货甲", receiverPhone: "13900000009", content: "设备一套" }, T0));
  if (!r.ok) throw new Error(r.error);
  return r.id;
};
const 到已放行 = async () => {
  const id = await 申请(); const v1 = await 版(id);
  expect(await 以(生产, () => 货.货已备好(生产, id, v1, T0))).toEqual({ ok: true });
  const version = await 版(id);
  expect(await 以(财务, () => 货.放行发货(财务, id, { version, confirmUnjudged: true, verdict: "同意" }, T0))).toEqual({ ok: true });
  return id;
};
const 停 = (u: 人) => prisma.entNotice.findMany({ where: { userId: u.id, dedupeKey: { startsWith: "ship-stop:" } } });
const 信 = (头: "cancel-invoice" | "cancel-refund", id = 项目id) => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: `${头}:${id}:` } }, orderBy: { title: "asc" } });
const 未读给 = async (头: "cancel-invoice" | "cancel-refund", u: 人) => (await 信(头)).filter((x) => x.userId === u.id && !x.readAt).map((x) => x.title);
let 号 = 0;
const 票 = async (amount: number, currency = "CNY") => {
  const r = await 以(财务, () => 建发票(财务, 项目id, { amount, currency, invoiceDate: 北京日(T0), invoiceNo: `T${String(++号).padStart(4, "0")}` }));
  if (!r.ok) throw new Error(r.error);
  return r.id;
};
const 记到账 = async (amount: number, currency = "CNY") => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: T0, currency, amount, userId: 销售.id } })).id;
const 认 = async (id: string) => expect(await 以(财务, () => 确认回款(财务, id, T0, "cash"))).toMatchObject({ ok: true });
const 到账 = async (amount: number, currency = "CNY") => { const id = await 记到账(amount, currency); await 认(id); return id; };
const 核 = (keep: number, u: 人 = 财务) => 以(u, () => 退动.确认取消Action(项目id, keep === 0 ? { keep, 清掉: true } : { keep }));
const 核好 = async (keep: number) => expect(await 核(keep)).toEqual({ ok: true });


const 退款登 = async (paymentId: string, amount: number) => { expect(await 以(销售, () => 退动.发起退款Action(项目id, { paymentId, amount, currency: "CNY", reason: "编造原因" }))).toEqual({ ok: true }); return (await prisma.entRefund.findFirstOrThrow({ where: { projectId: 项目id, paymentId } })).id; };
const 读掉 = () => prisma.entNotice.updateMany({ where: { readAt: null }, data: { readAt: T0 } });
const 改留 = async (x: Record<string, unknown>) => expect(await 以(财务, () => 退动.改留下金额Action(项目id, x))).toEqual({ ok: true });
const 数 = async () => [(await 未读给("cancel-invoice", 财二)).length, (await 未读给("cancel-refund", 销售)).length];
describe("差额变了又变、退款撤回之后（T-1432 审查第 2 轮）", () => {
  for (const 先读 of [true, false]) {
    it(`J 改留下 0→2000→0，差额 5000→3000→5000（${先读 ? "每条看过" : "都没看"}）`, async () => {
      await 到账(5000); await 票(5000); await 取消(); await 核好(0); expect(await 数()).toEqual([1, 1]);
      if (先读) await 读掉();
      await 改留({ keep: 2000 }); expect(await 数()).toEqual([1, 1]);
      if (先读) await 读掉();
      await 改留({ keep: 0, 清掉: true }); expect(await 数()).toEqual([1, 1]);
    });
  }
  it("J2 作废 2000 又开回 2000，票差额 5000→3000→5000", async () => {
    await 到账(5000); const v = await 票(2000); await 票(3000); await 取消(); await 核好(0);
    expect(await 以(财务, () => 作废发票(财务, v, "开错了", T0))).toMatchObject({ ok: true }); expect((await 数())[0]).toBe(1);
    await 票(2000); expect(await 未读给("cancel-invoice", 财二)).toEqual([expect.stringContaining("5,000")]);
  });
  it("K 登记退款 2000 后自己撤回：未读要写 5,000", async () => {
    const p = await 到账(5000); await 取消(); await 核好(0);
    const r = await 退款登(p, 2000); expect(await 未读给("cancel-refund", 销售)).toEqual([expect.stringContaining("3,000")]);
    expect(await 以(销售, () => 退动.撤回退款Action(r))).toMatchObject({ ok: true });
    expect(await 未读给("cancel-refund", 销售)).toEqual([expect.stringContaining("5,000")]);
  });
  it("K2 登记全额 5000 后财务退回：未读要写 5,000", async () => {
    const p = await 到账(5000); await 取消(); await 核好(0);
    const r = await 退款登(p, 5000); expect((await 数())[1]).toBe(0);
    expect(await 以(财务, () => 退动.退回退款Action(r, "编造说明"))).toMatchObject({ ok: true });
    console.log("K2 负责人未读", (await prisma.entNotice.findMany({ where: { userId: 销售.id, readAt: null } })).map((x) => x.title).join("|"));
    expect((await 数())[1]).toBe(1);
  });
  it("K3 登记全额 5000 后财务作废：负责人要有未读", async () => {
    const p = await 到账(5000); await 取消(); await 核好(0); const r = await 退款登(p, 5000);
    expect(await 以(财务, () => 退动.作废退款单(r, "编造说明"))).toMatchObject({ ok: true });
    console.log("K3 负责人未读", (await prisma.entNotice.findMany({ where: { userId: 销售.id, readAt: null } })).map((x) => x.title).join("|"));
    expect((await 数())[1]).toBe(1);
  });
  it("L 留下清成没约定：旧提醒要标已读", async () => {
    await 到账(5000); await 票(5000); await 取消(); await 核好(0);
    await 改留({ keep: null, 清掉: true }); expect(await 数()).toEqual([0, 0]);
  });
  it("M 两类互不误标", async () => {
    const p = await 到账(5000); const v = await 票(5000); await 票(1000); await 取消(); await 核好(0);
    const 退前 = await 未读给("cancel-refund", 销售); expect(退前).toHaveLength(1);
    expect(await 以(财务, () => 作废发票(财务, v, "开错了", T0))).toMatchObject({ ok: true });
    expect(await 未读给("cancel-refund", 销售)).toEqual(退前); const 票前 = await 未读给("cancel-invoice", 财二); expect(票前).toHaveLength(1);
    await 退款登(p, 5000); expect(await 未读给("cancel-invoice", 财二)).toEqual(票前); expect(await 未读给("cancel-refund", 销售)).toEqual([]);
  });
  it("N 取消→恢复→再取消；同次重复调用不多发", async () => {
    await 到账(5000); await 票(5000); await 取消(); await 核好(0); await 改回(); expect(await 数()).toEqual([0, 0]);
    vi.setSystemTime(new Date(T0.getTime() + 60000)); await 取消(); await 核好(0); expect(await 数()).toEqual([1, 1]);
    await 读掉(); await 取消后对一下(项目id); await 取消后对一下(项目id); expect(await 数()).toEqual([0, 0]);
  });
});
