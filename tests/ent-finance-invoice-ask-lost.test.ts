/** 丢单时没办完的开票申请自动撤回（T-1411）。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日期 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 看全部 } from "@/lib/team-scope";
import { 建发票 } from "@/packs/finance/lib/proof-db";
import { 提开票申请, 撤回开票申请, 退回开票申请, 退回待开, 读待开申请们, 读开票卡 } from "@/packs/finance/lib/board/invoice-ask-db";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 改项目节点 as 收口改节点 } from "@/lib/project/node-write";
import { 改项目节点 } from "@/app/(app)/projects/actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 项目id = "";
const 丢单话 = "项目已经丢单，不能申请开票";
const 造人 = async (key: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 提 = () => 以(销售, () => 提开票申请(销售, 项目id, { title: "编造抬头公司", invoiceKind: "普票", amount: 50, currency: "CNY" }));
const 提好 = async () => { const r = await 提(); if (!r.ok) throw new Error(r.error); return r.id; };
const 状态们 = async () => (await 看全部(() => prisma.entInvoiceRequest.findMany())).map((x) => x.status).sort();
const 撤回通知 = async () => (await prisma.entNotice.findMany({ where: { title: { contains: "项目丢单，自动撤回" } } })).map((n) => n.userId).sort();
const 撤回留痕 = () => 看全部(() => prisma.auditLog.count({ where: { action: "invoice-ask-withdraw" } }));
const 丢单 = () => 以(销售, () => 改项目节点(项目id, { phase: "商机", node: "首款到账", result: "丢单" }, { 备注: "客户不做了", 无效原因: "联系方式无效" }));
const 板块 = async (开: boolean) => { await 写能力开关("finance-board", 开); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "sales"); 财务 = await 造人("fin", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "首款到账", contractAmount: 100, contractCurrency: "CNY" } })).id;
  await prisma.entProjectFinance.create({ data: { projectId: 项目id, invoiceWish: "要票" } });
  忘掉企业版范围();
  for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true);
  await 板块(true);
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("待开的开票申请遇到丢单", () => {
  it("自动撤回：留痕写明原因、提的人和财务各一条通知、原待办办结、催办里没有", async () => {
    const id = await 提好();
    expect(await 丢单()).toMatchObject({ ok: true });
    expect(await 状态们()).toEqual(["已撤回"]);
    expect(await 撤回通知()).toEqual([销售.id, 财务.id].sort());
    expect(await 撤回留痕()).toBe(1);
    expect(await prisma.entNotice.count({ where: { dedupeKey: `invoice-ask:${id}`, readAt: null } })).toBe(0);
    expect(await 以(财务, () => 读待开申请们(财务))).toEqual([]);
  });
  it("已退回、已撤回、已开的申请和开出的票都不动", async () => {
    const 退 = await 提好();
    expect(await 以(财务, () => 退回开票申请(财务, 退, "抬头不对"))).toEqual({ ok: true });
    const 撤 = await 提好();
    expect(await 以(销售, () => 撤回开票申请(销售, 撤))).toEqual({ ok: true });
    const 开 = await 提好();
    expect(await 以(财务, () => 建发票(财务, 项目id, { amount: 50, currency: "CNY", invoiceDate: 北京日期(), invoiceNo: "A0001", askId: 开 }))).toMatchObject({ ok: true });
    const 前 = await 看全部(() => prisma.entProjectInvoice.findMany());
    expect(await 丢单()).toMatchObject({ ok: true });
    expect(await 状态们()).toEqual(["已开", "已撤回", "已退回"].sort());
    expect(await 看全部(() => prisma.entProjectInvoice.findMany())).toEqual(前);
    expect(await 撤回通知()).toEqual([]);
  });
  it("订单取消（异常状态）不自动撤", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
    await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "编造取消类" } });
    await 提好();
    expect(await 以(销售, () => 改项目节点(项目id, { phase: "订单", node: "生产备货", result: "异常状态" }, { categoryId: "dispute-cancel", 备注: "客户取消" }))).toMatchObject({ ok: true });
    expect(await 状态们()).toEqual(["待开"]);
  });
  it("订单取消后：开票页那行和开票卡标先别开，开票先问一句，照记才开；改回进程就不标了", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
    await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "编造取消类" } });
    await prisma.projectExceptionCategory.upsert({ where: { id: "void" }, update: {}, create: { id: "void", name: "编造作废类" } });
    const id = await 提好();
    const 行 = async () => (await 以(财务, () => 读待开申请们(财务)))![0].提示;
    const 卡 = async () => (await 以(销售, () => 读开票卡(销售, 项目id)))!.申请们[0].提醒;
    const 开 = (另?: object) => 以(财务, () => 建发票(财务, 项目id, { amount: 50, currency: "CNY", invoiceDate: 北京日期(), invoiceNo: "A0001", askId: id, ...另 }));
    expect(await 行()).toBeNull();
    for (const categoryId of ["dispute-cancel", "void"]) {
      await prisma.project.update({ where: { id: 项目id }, data: { result: "异常状态", exceptionCategoryId: categoryId } });
      expect(await 行(), categoryId).toBe("订单已取消，先别开");
      expect(await 卡(), categoryId).toContain("订单已取消，先别开");
    }
    expect(await 开()).toMatchObject({ ok: false, 要问: true, error: expect.stringContaining("订单已取消") });
    expect(await 状态们()).toEqual(["待开"]);
    expect(await 开({ redChecked: true })).toMatchObject({ ok: true });
    expect(await 状态们()).toEqual(["已开"]);
  });
  it("丢单留了钱的单、改回进程的单：不标订单已取消，开票不多问", async () => {
    const id = await 提好();
    await prisma.project.update({ where: { id: 项目id }, data: { result: "丢单" } });
    await prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { cancelStatus: "已核", cancelKeepAmount: 30, cancelKeepCurrency: "CNY" } });
    expect((await 以(财务, () => 读待开申请们(财务)))![0].提示).toBeNull();
    expect(await 以(财务, () => 建发票(财务, 项目id, { amount: 30, currency: "CNY", invoiceDate: 北京日期(), invoiceNo: "A0001", askId: id }))).toMatchObject({ ok: true });
  });
  it("改回进程：原申请不复活，能重新提", async () => {
    await 提好();
    expect(await 丢单()).toMatchObject({ ok: true });
    expect(await 以(销售, () => 改项目节点(项目id, { phase: "商机", node: "首款到账" }))).toMatchObject({ ok: true });
    expect(await 状态们()).toEqual(["已撤回"]);
    expect(await 提()).toMatchObject({ ok: true });
    expect(await 状态们()).toEqual(["已撤回", "待开"].sort());
  });
  it("提了申请后项目换了负责人再丢单：通知给现任负责人和财务，看不到这单的原负责人不收", async () => {
    await 提好();
    const 新 = await 造人("s2", "sales");
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 新.id } });
    await prisma.customer.updateMany({ data: { salesOwnerId: 新.id } });
    await prisma.project.updateMany({ data: { creatorId: 新.id } });
    忘掉企业版范围();
    expect(await 以(新, () => 改项目节点(项目id, { phase: "商机", node: "首款到账", result: "丢单" }, { 备注: "客户不做了", 无效原因: "联系方式无效" }))).toMatchObject({ ok: true });
    expect(await 撤回通知()).toEqual([新.id, 财务.id].sort());
  });
  it("上一次丢单核过留下 30，改回进程后再丢一次：新申请不能漏撤", async () => {
    expect(await 丢单()).toMatchObject({ ok: true });
    await prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { cancelStatus: "已核", cancelKeepAmount: 30, cancelKeepCurrency: "CNY" } });
    expect(await 以(销售, () => 改项目节点(项目id, { phase: "商机", node: "首款到账", result: null }, { 备注: "又谈上了" }))).toMatchObject({ ok: true });
    await 提好();
    expect(await 丢单()).toMatchObject({ ok: true });
    expect(await 状态们()).toEqual(["已撤回"]);
  });
  it.each([["没核留下多少", null, "已开"], ["核了留下 30", 30, "待开"]] as const)("丢单后作废已开的发票（%s）：没留钱的不回到待开，留了钱的照旧", async (_名, 留, 应) => {
    const 开 = await 提好();
    const r = await 以(财务, () => 建发票(财务, 项目id, { amount: 50, currency: "CNY", invoiceDate: 北京日期(), invoiceNo: "A0001", askId: 开 }));
    if (!r.ok) throw new Error(r.error);
    expect(await 丢单()).toMatchObject({ ok: true });
    if (留) await prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { cancelStatus: "已核", cancelKeepAmount: 留, cancelKeepCurrency: "CNY" } });
    const 票 = (await 看全部(() => prisma.entProjectInvoice.findFirstOrThrow())).id;
    const 话 = await 看全部(() => prisma.$transaction((tx) => 退回待开(tx, 项目id, 票)));
    expect(话).toBe(留 ? null : "项目已经丢单，原来那张开票申请不退回待开");
    expect(await 状态们()).toEqual([应]);
  });
  it("丢单以后提不了；财务核了留下金额大于 0 的照旧能提，再写一次丢单也不撤它", async () => {
    expect(await 丢单()).toMatchObject({ ok: true });
    expect(await 提()).toEqual({ ok: false, error: 丢单话 });
    expect((await 以(销售, () => 读开票卡(销售, 项目id)))!.能提).toBe(false);
    for (const keep of [null, 0]) {
      await prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { cancelStatus: "已核", cancelKeepAmount: keep } });
      expect(await 提(), `留下 ${keep}`).toEqual({ ok: false, error: 丢单话 });
    }
    await prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { cancelKeepAmount: 30, cancelKeepCurrency: "CNY" } });
    expect((await 以(销售, () => 读开票卡(销售, 项目id)))!.能提).toBe(true);
    expect(await 提()).toMatchObject({ ok: true });
    const p = { phase: "商机", node: "首款到账", result: "丢单" };
    await 以(销售, () => prisma.$transaction((tx) => 收口改节点(tx, { projectId: 项目id, 从: p, 到: p, 另写: {}, 操作人: 销售, 留痕: { userId: 销售.id } })));
    expect(await 状态们()).toEqual(["待开"]);
  });
  it("直接走写节点收口（系统脚本、合并等入口）一样撤", async () => {
    await 提好();
    const 从 = { phase: "商机", node: "首款到账", result: null };
    await 以(销售, () => prisma.$transaction((tx) => 收口改节点(tx, { projectId: 项目id, 从, 到: { ...从, result: "丢单" }, 另写: {}, 操作人: 销售, 留痕: { userId: 销售.id } })));
    expect(await 状态们()).toEqual(["已撤回"]);
  });
  it("同一下点两次丢单：只撤一次、只通知一次", async () => {
    await 提好();
    await Promise.all([丢单(), 丢单()]);
    await 丢单();
    expect(await 状态们()).toEqual(["已撤回"]);
    expect(await 撤回留痕()).toBe(1);
    expect(await 撤回通知()).toEqual([销售.id, 财务.id].sort());
  });
  it("财务板块关着：不动", async () => {
    await 提好();
    await 板块(false);
    expect(await 丢单()).toMatchObject({ ok: true });
    expect(await 状态们()).toEqual(["待开"]);
  });
  it("已开票、取消还没核：开票卡提示看要不要作废或开红字；核过的、不用核的、没开票的不挂", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
    await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "编造取消类" } });
    await 记启用时间(new Date(0));
    const 挂 = async () => !!(await 以(销售, () => 读开票卡(销售, 项目id)))!.取消后看票;
    const 取消 = () => 以(销售, () => 改项目节点(项目id, { phase: "订单", node: "生产备货", result: "异常状态" }, { categoryId: "dispute-cancel", 备注: "客户取消" }));
    const 开 = await 提好();
    expect(await 以(财务, () => 建发票(财务, 项目id, { amount: 50, currency: "CNY", invoiceDate: 北京日期(), invoiceNo: "A0001", askId: 开 }))).toMatchObject({ ok: true });
    expect(await 挂()).toBe(false);
    expect(await 取消()).toMatchObject({ ok: true });
    expect(await 挂()).toBe(true);
    await 看全部(() => prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { platformOrder: true } }));
    expect(await 挂()).toBe(true); // 平台单没核也挂
    await 看全部(() => prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { cancelStatus: "已核" } }));
    expect(await 挂()).toBe(false); // 核过了
    await 看全部(() => prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { platformOrder: false } }));
    await 看全部(() => prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { cancelStatus: null } }));
    await 看全部(() => prisma.entProjectInvoice.updateMany({ data: { voidedAt: new Date(1_700_000_000_000) } }));
    expect(await 挂()).toBe(false); // 票作废了
  });
});
