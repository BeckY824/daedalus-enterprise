/**
 * 回款和发票写口（T-1056 界面-11）：到账通知负责人、回单流水号查重、分给几单的发票整张作废、作废后应收日清掉、
 * 票种税点、抬头和金额自动对到申请。总开关关着照旧。数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 规则 } from "@/lib/enterprise/rules";
import { 记回款, 删回款 } from "@/packs/finance/lib/payment-db";
import { 确认回款, 建发票, 改发票, 作废发票 } from "@/packs/finance/lib/proof-db";
import { 凭证卡数据of } from "@/packs/finance/lib/proof-card-db";
import { 自动对申请 } from "@/lib/project/proof-rules";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 存付款阶段 } from "@/packs/finance/lib/board/stage-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 甲 = "", 乙 = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 日 = (n: number) => 北京日(T0 + n * 天);
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  const 造单 = async (name: string) => (await prisma.project.create({ data: { name, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", contractAmount: 1000, contractCurrency: "CNY" } })).id;
  甲 = await 造单("编造订单甲"); 乙 = await 造单("编造订单乙");
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 记 = async (u: 人, pid: string, 更多: Record<string, unknown> = {}) => {
  const 填 = { paidAt: 日(0), currency: "CNY", amount: 100, ...更多 };
  let r = await 以(u, () => 记回款(u, pid, 填));
  // 同额先问（T-1390）不是这里要测的：照记
  if (!r.ok && "同款" in r && r.同款) { const ids = r.同款.ids; r = await 以(u, () => 记回款(u, pid, { ...填, 照记: ids })); }
  if (!r.ok) throw new Error(r.error);
  return r;
};
const 确认 = (id: string) => 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"));
const 通知数 = () => prisma.entNotice.count({ where: { userId: 销售.id, dedupeKey: { startsWith: "payment-recorded:" } } });
const 录 = async (pid: string, 更多: Record<string, unknown> = {}) => {
  const x = { amount: 300, currency: "CNY", invoiceDate: 日(0), invoiceNo: "BZ001", ...更多 };
  let r = await 以(财务, () => 建发票(财务, pid, x));
  if (!r.ok && r.核对指纹) r = await 以(财务, () => 建发票(财务, pid, { ...x, crossChecked: (r as { 核对指纹?: string }).核对指纹 }));
  if (!r.ok) throw new Error(r.error);
  return r.id;
};
const 票 = (id: string) => prisma.entProjectInvoice.findUniqueOrThrow({ where: { id } });
const 废 = (id: string) => 以(财务, () => 作废发票(财务, id, "开错了", new Date(T0))).then(async (r) => (r.ok || r.error !== "原因要从列表里选" ? r : 以(财务, () => 作废发票(财务, id, "其他原因：开错了", new Date(T0)))));
const 卡 = async (pid: string) => 以(财务, async () => (await 凭证卡数据of(财务, await 权限组织(), { ...(await prisma.project.findUniqueOrThrow({ where: { id: pid } })), 已加入: [] } as never))!);
const 段们 = () => prisma.entPaymentStage.findMany({ where: { projectId: 甲, voidedAt: null }, orderBy: { sort: "asc" } });

describe("到账通知负责人", () => {
  it("财务登记通知一次，再确认不重发", async () => {
    const r = await 记(财务, 甲);
    expect(await 通知数()).toBe(1);
    expect(await 确认(r.id!)).toMatchObject({ ok: true });
    expect(await 通知数()).toBe(1);
  });
  it("自己登记不通知自己，财务确认后通知", async () => {
    const r = await 记(销售, 甲);
    expect(await 通知数()).toBe(0);
    await 确认(r.id!);
    expect(await 通知数()).toBe(1);
  });
  it("关着照旧：不通知", async () => {
    await 开(false);
    const r = await 记(财务, 甲);
    await 确认(r.id!);
    expect(await 通知数()).toBe(0);
  });
});

describe("记上了的回款又被删（T-1541）", () => {
  const 删了的 = () => prisma.entNotice.findMany({ where: { userId: 销售.id, dedupeKey: { startsWith: "payment-deleted:" } } });
  const 没读的记上 = () => prisma.entNotice.count({ where: { userId: 销售.id, dedupeKey: { startsWith: "payment-recorded:" }, readAt: null } });
  it("财务记、财务删：负责人收一条，原来那条收掉", async () => {
    const r = await 记(财务, 甲), 留 = await 记(财务, 甲, { amount: 200 });
    expect(await 以(财务, () => 删回款(财务, r.id!))).toMatchObject({ ok: true });
    const 们 = await 删了的();
    expect(们.map((n) => [n.dedupeKey, n.link])).toEqual([[`payment-deleted:${r.id}`, `/projects/${甲}?card=project-amount#project-amount`]]);
    expect(们[0].title).toContain("被删了");
    expect(await 没读的记上()).toBe(1); // 另一笔的那条还在
    expect(留.id).toBeTruthy();
  });
  it("自己删的、没告诉过的：不发", async () => {
    const a = await 记(财务, 甲);
    await 以(销售, () => 删回款(销售, a.id!));
    const b = await 记(销售, 甲, { amount: 200 });
    await 以(财务, () => 删回款(财务, b.id!));
    expect(await 删了的()).toHaveLength(0);
    expect(await 没读的记上()).toBe(0);
  });
  it("板块关着：不发", async () => {
    const r = await 记(财务, 甲);
    await 开(false);
    await 以(财务, () => 删回款(财务, r.id!));
    expect(await 删了的()).toHaveLength(0);
  });
});

describe("回单流水号", () => {
  const 行 = (id: string) => prisma.entProjectPayment.findUniqueOrThrow({ where: { id } });
  it("别处用过提示带另一单名，不拦；同一笔拆两行不算重", async () => {
    const a = await 记(销售, 甲, { receiptNo: " LS-1 ", payerName: "编造付款方" });
    expect(a.提醒).toBeUndefined();
    expect(await 行(a.id!)).toMatchObject({ receiptNo: "LS-1", payerName: "编造付款方" });
    await prisma.entProjectPayment.create({ data: { projectId: 甲, paidAt: new Date(T0), currency: "CNY", amount: 1, receiptNo: "LS-1", splitFromId: a.id! } });
    expect((await 卡(甲)).回款.各笔[a.id!].重号话).toBeUndefined();
    const b = await 记(销售, 乙, { receiptNo: "LS-1" });
    expect(b.提醒).toContain("编造订单甲");
    expect((await 卡(乙)).回款.各笔[b.id!].重号话).toContain("编造订单甲");
  });
  it("打不开另一单的人只知道在另一单用过，不带名字", async () => {
    const 别人 = await 造人("s2", "SALES", "sales");
    const 客户 = (await prisma.customer.create({ data: { name: "编造客户二", phone: "13800000002", salesOwnerId: 别人.id } })).id;
    const 丙 = (await prisma.project.create({ data: { name: "编造订单丙", customerId: 客户, ownerId: 别人.id, creatorId: 别人.id, phase: "商机", node: "签订合同", contractAmount: 1000, contractCurrency: "CNY" } })).id;
    await setSetting(规则.按组织看客户.key, true);
    invalidateSettingsCache();
    忘掉企业版范围();
    await 记(销售, 甲, { receiptNo: "LS009" });
    const b = await 记(别人, 丙, { receiptNo: "LS009" });
    expect(b.提醒).toBe("这个流水号在另一单用过");
  });
  it("另一单在公海时名字打码", async () => {
    await 记(销售, 甲, { receiptNo: "LS-2" });
    await prisma.project.update({ where: { id: 甲 }, data: { pooledAt: new Date(T0), name: "13800000009" } });
    const b = await 记(销售, 乙, { receiptNo: "LS-2" });
    expect(b.提醒).toBeTruthy();
    expect(b.提醒).not.toContain("13800000009");
  });
  it("关着照旧：两列不写、不提示", async () => {
    await 开(false);
    await 记(销售, 甲, { receiptNo: "LS-3", payerName: "编造付款方" });
    const b = await 记(销售, 乙, { receiptNo: "LS-3" });
    expect(b.提醒).toBeUndefined();
    expect(await 行(b.id!)).toMatchObject({ receiptNo: null, payerName: null });
  });
});

describe("分给几单的发票", () => {
  const 分两单 = async () => [await 录(甲, { orderCount: 2, invoiceTotal: 1000 }), await 录(乙, { amount: 200 })];
  it("作废一张 = 整张一起作废；卡上带单数和还差多少没分", async () => {
    const [a, b] = await 分两单();
    expect((await 卡(甲)).发票卡.发票们[0]).toMatchObject({ 整张单数: 2, 还差: 500 });
    expect(await 废(a)).toMatchObject({ ok: true });
    expect((await 票(a)).voidedAt).toBeTruthy();
    expect((await 票(b)).voidedAt).toBeTruthy();
    expect(await prisma.auditLog.count({ where: { action: "invoice-void" } })).toBe(2);
  });
  it("有一单动不了就整张不作废并说明", async () => {
    const [a, b] = await 分两单();
    await prisma.project.update({ where: { id: 乙 }, data: { pooledAt: new Date(T0), name: "13800000008" } });
    const r = await 废(a);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("整张都没作废");
    expect((r as { error: string }).error).not.toContain("13800000008");
    expect((await 票(a)).voidedAt).toBeNull();
    expect((await 票(b)).voidedAt).toBeNull();
  });
  it("另一单在回收站也整张不作废", async () => {
    const [a] = await 分两单();
    await prisma.project.update({ where: { id: 乙 }, data: { deletedAt: new Date(T0) } });
    expect(await 废(a)).toMatchObject({ ok: false, error: expect.stringContaining("编造订单乙") });
    expect((await 票(a)).voidedAt).toBeNull();
  });
  it("关着照旧：只作废这一行，卡上不带新字段", async () => {
    const [a, b] = await 分两单();
    await 开(false);
    expect((await 卡(甲)).发票卡.发票们[0]).not.toHaveProperty("整张单数");
    expect((await 卡(甲)).发票卡.发票们[0]).not.toHaveProperty("还差");
    expect(await 废(a)).toMatchObject({ ok: true });
    expect((await 票(b)).voidedAt).toBeNull();
  });
});

describe("作废后应收日", () => {
  const 排段 = async () => expect(await 以(财务, () => 存付款阶段(财务, 甲, [
    { name: "开票后", percent: 30, triggerEvent: "开票", days: 10, dayKind: "自然日" },
    { name: "手填", percent: 70, triggerEvent: "开票", dueDate: 日(400) },
  ], { 现在: new Date(T0) }))).toMatchObject({ ok: true });
  it("清掉；还有别的有效发票按剩下最早一张重算；手填日期不动", async () => {
    await 排段();
    const 早 = await 录(甲);
    const 晚 = await 录(甲, { invoiceNo: "BZ002", invoiceDate: 日(5) });
    const 起 = (await 段们())[0].dueAt!.getTime();
    const 手 = (await 段们())[1].dueAt!.getTime();
    await 废(早);
    expect((await 段们())[0].dueAt!.getTime()).toBe(起 + 5 * 天);
    await 废(晚);
    const [一, 二] = await 段们();
    expect(一).toMatchObject({ eventAt: null, dueAt: null });
    expect(二).toMatchObject({ eventAt: null });
    expect(二.dueAt!.getTime()).toBe(手);
  });
  it("红字票不算有效票：只剩红字票清掉；红字票不记开票；红字改成蓝字才记", async () => {
    await 排段();
    const 蓝 = await 录(甲);
    const 起 = (await 段们())[0].dueAt!.getTime();
    const 红 = await 录(甲, { invoiceNo: "HZ001", amount: -100, red: true, invoiceDate: 日(1) });
    await 废(蓝);
    expect((await 段们())[0]).toMatchObject({ eventAt: null, dueAt: null });
    await 录(甲, { invoiceNo: "HZ002", amount: -50, red: true, invoiceDate: 日(2) });
    expect((await 段们())[0]).toMatchObject({ eventAt: null, dueAt: null });
    const r = await 以(财务, () => 改发票(财务, 红, { amount: 300, currency: "CNY", invoiceDate: 日(1), invoiceNo: "HZ001", amountReason: "金额录错了", prevAmount: -100, prevCurrency: "CNY" }));
    expect(r).toMatchObject({ ok: true });
    expect((await 段们())[0].dueAt!.getTime()).toBe(起 + 天);
  });
});

describe("改开票日", () => {
  it("应收日跟着重算，手填的不动", async () => {
    await 以(销售, () => 存付款阶段(销售, 甲, [
      { name: "首款", amount: 400, currency: "CNY", triggerEvent: "开票", days: 30, dayKind: "自然日" },
      { name: "尾款", amount: 600, currency: "CNY", triggerEvent: "开票", days: 10, dayKind: "自然日", dueDate: 日(60) },
    ], { reason: "测试" } as never));
    const id = await 录(甲);
    const [起, 手] = (await 段们()).map((s) => s.dueAt!.getTime());
    const r = await 以(财务, () => 改发票(财务, id, { amount: 300, currency: "CNY", invoiceDate: 日(5), invoiceNo: "BZ001" }));
    expect(r.ok).toBe(true);
    const [一, 二] = await 段们();
    expect(一.dueAt!.getTime()).toBe(起 + 5 * 天);
    expect(二.dueAt!.getTime()).toBe(手);
  });
});

describe("票种和税点", () => {
  const 提申请 = () => prisma.entInvoiceRequest.create({ data: { projectId: 甲, title: "编造抬头", invoiceKind: "专票", taxRate: 13, amount: 300, currency: "CNY", byUserId: 销售.id, createdAt: new Date(T0) } });
  it("录、改都存得下；对上申请时手改的为准；不认乱填", async () => {
    const 单 = await 提申请();
    const a = await 录(甲, { askId: 单.id, invoiceKind: "专票", taxRate: 6 });
    expect(await 票(a)).toMatchObject({ invoiceKind: "专票", taxRate: 6 });
    expect(await 以(财务, () => 改发票(财务, a, { amount: 300, currency: "CNY", invoiceDate: 日(0), invoiceNo: "BZ001", invoiceKind: "普票", taxRate: null }))).toMatchObject({ ok: true });
    expect(await 票(a)).toMatchObject({ invoiceKind: "普票", taxRate: null });
    expect((await 卡(甲)).发票卡.发票们[0]).toMatchObject({ 票种: "普票" });
    expect(await 以(财务, () => 建发票(财务, 甲, { amount: 1, currency: "CNY", invoiceDate: 日(0), invoiceNo: "BZ009", taxRate: 101 }))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 建发票(财务, 甲, { amount: 1, currency: "CNY", invoiceDate: 日(0), invoiceNo: "BZ009", invoiceKind: "乱填" }))).toMatchObject({ ok: false });
  });
  it("关着照旧：两列不写", async () => {
    await 开(false);
    const a = await 录(甲, { invoiceKind: "专票", taxRate: 6 });
    expect(await 票(a)).toMatchObject({ invoiceKind: null, taxRate: null });
  });
});

describe("说过开好了的发票又作废（T-1543）", () => {
  const 收的 = (头: string) => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: 头 } } });
  it("申请的人收一条、写着原因，原来那条收掉；没有申请过的票作废不发；重复作废不重发", async () => {
    const 单 = await prisma.entInvoiceRequest.create({ data: { projectId: 甲, title: "编造抬头", invoiceKind: "专票", taxRate: 13, amount: 300, currency: "CNY", byUserId: 销售.id, createdAt: new Date(T0) } });
    const a = await 录(甲, { askId: 单.id });
    expect((await 收的(`invoice-ask-done:${a}`)).map((n) => n.userId)).toEqual([销售.id]);
    expect(await 废(a)).toMatchObject({ ok: true });
    await 废(a);
    const 们 = await 收的("invoice-voided:");
    expect(们.map((n) => [n.userId, n.link])).toEqual([[销售.id, `/projects/${甲}?card=project-invoices-fold#project-invoices-fold`]]);
    expect(们[0].body).toContain("原因：");
    expect((await 收的(`invoice-ask-done:${a}`)).every((n) => n.readAt)).toBe(true);
    const b = await 录(乙, { invoiceNo: "BZ077" });
    await 废(b);
    expect(await 收的("invoice-voided:")).toHaveLength(1);
  });
});

describe("抬头和金额自动对到申请", () => {
  const 单 = (id: string, title: string, amount: number) => ({ id, title, amount, currency: "CNY" });
  const 们 = [单("a", "编造抬头（甲）", 300), 单("b", "编造抬头乙", 300), 单("c", "编造抬头乙", 300)];
  it("唯一对上", () => expect(自动对申请(们, { 抬头: " 编造抬头(甲) ", 数: 300, 币: "CNY" })).toEqual({ id: "a", 几张: 1 }));
  it("多张让财务自己选", () => expect(自动对申请(们, { 抬头: "编造抬头乙", 数: 300, 币: "CNY" })).toEqual({ 几张: 2 }));
  it("对不上", () => {
    expect(自动对申请(们, { 抬头: "编造抬头（甲）", 数: 301, 币: "CNY" })).toEqual({ 几张: 0 });
    expect(自动对申请(们, { 抬头: "", 数: 300, 币: "CNY" })).toEqual({ 几张: 0 });
  });
});

// ---------------------------------------------------------------- 作废和红字只做一样（T-1396）
const 红 = (pid: string, 额 = -300, 更多: Record<string, unknown> = {}) => 以(财务, () => 建发票(财务, pid, { amount: 额, red: true, currency: "CNY", invoiceDate: 日(1), invoiceNo: "HZ001", ...更多 }));
const 合计 = async (pid: string) => (await prisma.entProjectInvoice.aggregate({ where: { projectId: pid, voidedAt: null }, _sum: { amount: true } }))._sum.amount ?? 0;
const 直废 = (id: string, 照记: boolean) => 以(财务, () => 作废发票(财务, id, "其他原因：开错了", new Date(T0), false, 照记));
const 照记日志 = (action: string, 字: string) => prisma.auditLog.count({ where: { action, summary: { contains: 字 } } });
const 要问话 = { ok: false, 要问: true };

it("T-1396 原票有效：录红字、再录重开都不问，合计对", async () => {
  await 录(甲);
  expect(await 红(甲)).toMatchObject({ ok: true });
  await 录(甲, { invoiceNo: "BZ002" });
  expect(await 合计(甲)).toBe(300);
  expect(await 照记日志("invoice-create", "照记红字")).toBe(0);
});

it("T-1396 原票作废再录红字：先问，照记能存并进日志；只录重开合计对", async () => {
  await 废(await 录(甲));
  expect(await 红(甲)).toMatchObject({ ...要问话, error: "这张票已经作废，再记红字会多减一次，还要录吗？" });
  expect(await 合计(甲)).toBe(0);
  await 录(乙, { invoiceNo: "BZ003" });
  await 废((await prisma.entProjectInvoice.findFirstOrThrow({ where: { projectId: 乙 } })).id);
  await 录(乙, { invoiceNo: "BZ004" });
  expect(await 合计(乙)).toBe(300);
  expect(await 红(甲, -300, { redChecked: true })).toMatchObject({ ok: true });
  expect(await 照记日志("invoice-create", "照记红字")).toBe(1);
});

it("T-1396 先录红字再作废原票：作废前先问，照记能作废", async () => {
  const 原 = await 录(甲);
  expect(await 红(甲)).toMatchObject({ ok: true });
  expect(await 直废(原, false)).toMatchObject(要问话);
  expect((await 票(原)).voidedAt).toBeNull();
  expect(await 直废(原, true)).toMatchObject({ ok: true });
  expect((await 票(原)).voidedAt).toBeTruthy();
  expect(await 照记日志("invoice-void", "照记作废")).toBe(1);
});

it("T-1396 原票作废、已重开，再录红字也先问：点不记合计仍是重开那张的数，照记能存", async () => {
  await 废(await 录(甲));
  await 录(甲, { invoiceNo: "BZ002" });
  expect(await 红(甲)).toMatchObject({ ...要问话, error: "有一张同额的票已经作废，这笔红字要是冲它的，会再减一次，确认要记吗？" });
  expect(await 合计(甲)).toBe(300);
  expect(await 红(甲, -300, { redChecked: true })).toMatchObject({ ok: true });
  expect(await 合计(甲)).toBe(0);
});

it("T-1396 一张票分几个订单：录红字按本订单那一行比", async () => {
  const a = await 录(甲, { orderCount: 2, invoiceTotal: 500 });
  await 录(乙, { amount: 200 });
  expect(await 废(a)).toMatchObject({ ok: true });
  expect(await 红(甲)).toMatchObject(要问话);
  expect(await 红(乙, -200, { invoiceNo: "HZ002" })).toMatchObject(要问话);
  expect(await 红(甲, -500, { invoiceNo: "HZ003" })).toMatchObject({ ok: true });
});
it("T-1396 一张票分几个订单：另一单那一行被红冲过，作废也先问", async () => {
  const a = await 录(甲, { orderCount: 2, invoiceTotal: 500 });
  const b = await 录(乙, { amount: 200 });
  expect(await 红(乙, -200)).toMatchObject({ ok: true });
  expect(await 直废(a, false)).toMatchObject(要问话);
  expect([(await 票(a)).voidedAt, (await 票(b)).voidedAt]).toEqual([null, null]);
  expect(await 直废(a, true)).toMatchObject({ ok: true });
  expect((await 票(b)).voidedAt).toBeTruthy();
  expect(await 照记日志("invoice-void", "照记作废")).toBe(1);
});

it("T-1396 币种不同、部分红冲：不问，照存", async () => {
  await 废(await 录(甲));
  expect(await 红(甲, -300, { currency: "USD" })).toMatchObject({ ok: true });
  expect(await 红(甲, -100, { invoiceNo: "HZ002" })).toMatchObject({ ok: true });
  const 原 = await 录(乙, { invoiceNo: "BZ002" });
  expect(await 红(乙, -100, { invoiceNo: "HZ003" })).toMatchObject({ ok: true });
  expect(await 直废(原, false)).toMatchObject({ ok: true });
});

it("T-1396 改成红字、改红字金额也先问；只改日期号码不问", async () => {
  await 废(await 录(甲));
  const 改 = (id: string, x: Record<string, unknown>) => 以(财务, () => 改发票(财务, id, { currency: "CNY", invoiceDate: 日(1), amountReason: "金额录错了", prevCurrency: "CNY", ...x }));
  const 蓝 = await 录(甲, { invoiceNo: "BZ002", amount: 500 });
  const 变红 = { amount: -300, red: true, invoiceNo: "BZ002", prevAmount: 500 };
  expect(await 改(蓝, 变红)).toMatchObject(要问话);
  expect((await 票(蓝)).amount).toBe(500);
  expect(await 改(蓝, { ...变红, redChecked: true })).toMatchObject({ ok: true });
  expect(await 改(蓝, { amount: -300, red: true, invoiceNo: "BZ005", invoiceDate: 日(2), prevAmount: -300 })).toMatchObject({ ok: true });
  const r = await 红(甲, -100);
  if (!r.ok) throw new Error(r.error);
  const 加额 = { amount: -300, red: true, invoiceNo: "HZ001", prevAmount: -100 };
  expect(await 改(r.id, 加额)).toMatchObject(要问话);
  expect(await 改(r.id, { ...加额, redChecked: true })).toMatchObject({ ok: true });
  expect(await 照记日志("invoice-update", "照记红字")).toBe(2);
});
