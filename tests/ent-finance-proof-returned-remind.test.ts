/**
 * 付款凭证被财务退回、销售不补（T-1456）：到期提醒照出；「到账等确认」改催负责人，补传后转回催财务。
 * 数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 财务提醒扫一遍 } from "@/lib/project/finance-board/due-remind";
import { 记启用时间 } from "@/lib/project/finance-board/settings";

const T0 = 1_900_000_000_000, 时 = 3_600_000, 天 = 24 * 时;
/** T0 + n 天的北京 10:46（T0 本身是周一凌晨） */
const 第 = (n: number) => new Date(T0 + n * 天 + 9 * 时);
const 零点 = (n: number) => new Date(`${北京日(第(n))}T00:00:00+08:00`);
let 管: string, 上级: string, 销售: string, 财务: string, 项目id: string;

const 造人 = async (key: string, role: string, bizRole: string, managerId?: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return u.id;
};
const 记号 = (userId: string, 类: "wait" | "due" = "wait") => prisma.entNotice.findMany({ where: { userId, dedupeKey: { startsWith: `dueitem:fin:${类}:` } }, orderBy: [{ createdAt: "asc" }, { dedupeKey: "asc" }] });
const 数 = async (u: string, 类: "wait" | "due" = "wait") => (await 记号(u, 类)).length;
const 扫 = (n: number) => 财务提醒扫一遍(第(n));

const 款 = (amount = 1000) => prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: 第(0), currency: "CNY", amount, userId: 销售, createdAt: 第(0) } });
/** 一张凭证：第 传 天传的；退 = 第几天被退回 */
const 证 = (paymentId: string, 传: number, 退?: number) => prisma.attachment.create({ data: { paymentId, projectId: 项目id, name: "凭证.png", mime: "image/png", size: 1, sha256: "x", userId: 销售, createdAt: 第(传), returnedAt: 退 === undefined ? null : 第(退), returnedById: 退 === undefined ? null : 财务 } });
const 段 = (amount: number, due: number) => prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 1, name: "第1段", amount, currency: "CNY", dueAt: 零点(due) } });

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 上级 = await 造人("boss", "SALES", "sales");
  销售 = await 造人("s1", "SALES", "sales", 上级); 财务 = await 造人("fin", "SALES", "admin");
  开票列表财务.add(财务);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务]);
  const 客户 = await prisma.customer.create({ data: { name: "客户1", phone: "13900000001", salesOwnerId: 销售 } });
  项目id = (await prisma.project.create({ data: { name: "订单1", customerId: 客户.id, ownerId: 销售, creatorId: 销售, phase: "订单", node: "签订合同", contractAmount: 1000, contractCurrency: "CNY" } })).id;
  忘掉企业版范围();
  for (const k of ["finance-mgmt", "finance-board", "finance-proof", "invoice-by-amount"] as const) await 写能力开关(k, true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
  await 记启用时间(第(-30));
  invalidateSettingsCache();
});
afterEach(() => { 开票列表财务.delete(财务); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("凭证退回没补", () => {
  it("段到期照催；满 1 个催负责人、满 2 个催直属上级，财务不收，各一次", async () => {
    await 段(1000, 0); await 证((await 款()).id, 0, 0);
    await 扫(0);
    expect(await 数(销售, "due")).toBe(1);
    expect((await 记号(销售, "due"))[0].body).toContain("还欠 1,000 CNY");
    await 扫(1); expect(await 数(销售)).toBe(0);
    await 扫(2); await 扫(2);
    expect((await 记号(销售)).map((r) => r.title)).toEqual(["付款凭证被财务退回，请补传：订单1"]);
    expect((await 记号(销售))[0].link).toContain("card=project-payments-fold");
    expect(await 数(上级)).toBe(0);
    await 扫(3); await 扫(4);
    expect([await 数(销售), await 数(上级), await 数(财务), await 数(管)]).toEqual([1, 1, 0, 0]);
    expect(`${(await 记号(销售))[0].body}${(await 记号(上级))[0].body}`).not.toMatch(/1,?000|CNY/);
  });
  it("补传后到期条停、财务从补传起算；又被退回再催负责人", async () => {
    await 段(1000, 0); const p = await 款(); await 证(p.id, 0, 0);
    await 扫(2); await 扫(3);
    await 证(p.id, 7);
    await 扫(7);
    expect((await 记号(销售, "due")).filter((r) => r.createdAt >= 零点(7))).toEqual([]);
    await 扫(8); expect(await 数(财务)).toBe(0);
    await 扫(9);
    expect((await 记号(财务)).map((r) => r.title)).toEqual(["到账等确认：订单1"]);
    await prisma.attachment.updateMany({ where: { returnedAt: null }, data: { returnedAt: 第(9), returnedById: 财务 } });
    await 扫(9); expect(await 数(销售)).toBe(1);
    await 扫(10); expect(await 数(销售)).toBe(1);
    await 扫(11);
    expect([await 数(销售), await 数(财务)]).toEqual([2, 1]);
  });
  it("催过财务一次的，补传后照样再催（去重键换了）", async () => {
    const p = await 款(); await 证(p.id, 0);
    await 扫(2); expect(await 数(财务)).toBe(1);
    await prisma.attachment.updateMany({ data: { returnedAt: 第(2), returnedById: 财务 } });
    await 证(p.id, 2);
    await 扫(4); expect(await 数(财务)).toBe(2);
  });
  it("还有一张有效、从没退回、从没传过：算收过、催财务", async () => {
    for (const 造 of [async (id: string) => { await 证(id, 0, 0); await 证(id, 0); }, async (id: string) => { await 证(id, 0); }, async () => {}]) await 造((await 款()).id);
    await 段(3000, 0);
    await 扫(0); await 扫(2);
    expect([await 数(销售, "due"), await 数(销售), await 数(财务)]).toEqual([0, 0, 3]);
  });
  it("两笔里只有退回那笔不冲；财务直接确认后两种都停", async () => {
    await 段(1000, 0); const 退 = await 款(400); await 证(退.id, 0, 0); await 证((await 款(600)).id, 0);
    await 扫(0);
    expect((await 记号(销售, "due"))[0].body).toContain("还欠 400 CNY");
    await prisma.entProjectPayment.updateMany({ data: { confirmedAt: 第(0), confirmedById: 财务 } });
    await 扫(7);
    expect([await 数(销售, "due"), await 数(销售)]).toEqual([1, 0]);
  });
  it("上线前就退回的从开关打开起算", async () => {
    await 证((await 款()).id, 0, 0);
    await prisma.setting.deleteMany({ where: { key: "enterprise.finance_board_since" } });
    await prisma.setting.create({ data: { key: "enterprise.finance_board_since", value: JSON.stringify(第(-1).toISOString()) } });
    await prisma.attachment.updateMany({ data: { returnedAt: 第(-10) } });
    invalidateSettingsCache();
    await 扫(0); expect(await 数(销售)).toBe(0);
    await 扫(1); expect(await 数(销售)).toBe(1);
  });
  it("负责人停用发上级和系统管理员；在公海只告诉系统管理员一次；删了的不催", async () => {
    await 证((await 款()).id, 0, 0);
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: 第(0) } });
    await 扫(3); await 扫(4);
    expect([await 数(销售), await 数(上级), await 数(管), await 数(财务)]).toEqual([0, 0, 1, 0]);
    expect((await 记号(管))[0].body).toContain("请先安排负责人");
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: null } });
    await prisma.user.update({ where: { id: 销售 }, data: { active: false } });
    忘掉企业版范围();
    await 扫(2);
    expect([await 数(销售), await 数(上级), await 数(管), await 数(财务)]).toEqual([0, 1, 2, 0]);
    expect((await 记号(上级))[0].body).toContain("已停用");
    await prisma.project.update({ where: { id: 项目id }, data: { deletedAt: 第(2) } });
    await 扫(3);
    expect([await 数(上级), await 数(管)]).toEqual([1, 2]);
  });
});
