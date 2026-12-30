/**
 * 老单启用后又加了新的（T-1056）：回款选收原来的还是收新加的、改归属留日志、其它单和开关关着照旧。
 * 测试数据都是编的；时间用注入的固定毫秒数。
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
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 记回款 } from "@/packs/finance/ui/projects/payment-actions";
import { 改回款归属 } from "@/packs/finance/ui/projects/id/finance/pay-part-actions";
import { 读回款归份 } from "@/packs/finance/lib/board/pay-part-db";
import { 确认回款 } from "@/packs/finance/lib/proof-db";
import { 存付款阶段 } from "@/packs/finance/lib/board/stage-db";
import { 付款情况 } from "@/packs/finance/lib/board/stage-view-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 别人: 人, 客户id = "", 项目id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };

/** 原来 1000；老单 = 启用前签的。加钱 = 打开以后生效的补充协议 500 */
const 造单 = async ({ 老 = true, 加 = 500 }: { 老?: boolean; 加?: number } = {}) => {
  const p = await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", contractAmount: 1000 + 加, contractCurrency: "CNY", ...(老 ? { signDate: new Date(T0 - 10 * 天) } : {}) } });
  if (加) await prisma.entContractChange.create({ data: { projectId: p.id, kind: "补充协议", status: "已生效", newAmount: 加, newCurrency: "CNY", reason: "编造原因", byUserId: 销售.id } });
  项目id = p.id;
  忘掉企业版范围();
};
beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin"); 别人 = await 造人("s2", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 记 = (amount: number, part?: "原来的" | "新加的", u: 人 = 销售) => 以(u, () => 记回款(项目id, { paidAt: 北京日(new Date(T0)), currency: "CNY", amount, ...(part ? { part } : {}) }));
const 归们 = async () => (await prisma.entProjectPayment.findMany({ where: { projectId: 项目id }, orderBy: { amount: "asc" } })).map((r) => r.part);
const 归份 = (u: 人 = 销售) => 以(u, () => 读回款归份(u, 项目id));

describe("登记回款选收哪一样", () => {
  it("两样都欠：不选拒记，选了按选的记，操作记录写明", async () => {
    await 造单();
    expect(await 归份()).toMatchObject({ 欠原: true, 欠新: true, 默认: null });
    expect(await 记(100)).toMatchObject({ ok: false, error: expect.stringContaining("收原来的还是收新加的") });
    expect(await 归们()).toEqual([]);
    expect(await 记(100, "原来的")).toMatchObject({ ok: true });
    expect(await 记(200, "新加的", 财务)).toMatchObject({ ok: true });
    expect(await 归们()).toEqual(["原来的", "新加的"]);
    expect(await prisma.auditLog.count({ where: { entity: "EntProjectPayment", summary: { contains: "（收新加的）" } } })).toBe(1);
  });

  it("只有一样欠就默认那样；两样都收够默认新加的", async () => {
    await 造单();
    await 记(500, "新加的");
    expect(await 归份()).toMatchObject({ 欠原: true, 欠新: false, 默认: "原来的" });
    expect(await 记(1000)).toMatchObject({ ok: true });
    expect(await 归们()).toEqual(["新加的", "原来的"]);
    expect(await 归份()).toMatchObject({ 欠原: false, 欠新: false, 默认: "新加的" });
  });

  it("新单、没加过钱的老单、总开关关着：不分，part 不写", async () => {
    let 额 = 100; // 每轮不同金额：同客户相近几天同金额会先问一句（T-1390）
    for (const 造 of [() => 造单({ 老: false }), () => 造单({ 加: 0 }), async () => { await 造单(); await 开(false); }]) {
      await 造();
      expect(await 归份()).toBeNull();
      expect(await 记(额++, "新加的")).toMatchObject({ ok: true });
      expect(await 归们()).toEqual([null]);
    }
  });
});

describe("改归属", () => {
  const 一笔 = async () => { await 造单(); await 记(100, "原来的"); return (await prisma.entProjectPayment.findFirstOrThrow({ where: { projectId: 项目id } })).id; };
  const 改 = (id: string, u: 人 = 销售) => 以(u, () => 改回款归属(id, "新加的"));
  const 日志 = () => prisma.auditLog.count({ where: { entity: "Project", summary: { contains: "改成收新加的" } } });

  it("负责人和财务能改并留日志；别人带编号调也拒", async () => {
    const id = await 一笔();
    expect((await 改(id, 别人)).ok).toBe(false);
    expect(await 归们()).toEqual(["原来的"]);
    expect(await 改(id, 财务)).toEqual({ ok: true });
    expect(await 归们()).toEqual(["新加的"]);
    expect(await 日志()).toBe(1);
  });

  it("负责人、老板、财务能改，主管改得了自己名下的；下属的单主管、别的销售、市场都不能", async () => {
    const id = await 一笔();
    const 老板 = await 造人("boss", "ADMIN", "director"), 主管 = await 造人("mgr", "MANAGER", "sales_mgr"), 市场 = await 造人("mk", "MANAGER", "marketing_mgr");
    await prisma.entMember.update({ where: { userId: 销售.id }, data: { managerId: 主管.id } });
    忘掉企业版范围();
    for (const u of [别人, 市场, 主管]) expect((await 改(id, u)).ok, u.name).toBe(false);
    // 主管看得到下属的单，但改不了：话照实说，不把主管列进能改的人里
    expect(await 改(id, 主管)).toEqual({ ok: false, error: "只有项目负责人、系统管理员或财务能改" });
    expect(await 归们()).toEqual(["原来的"]);
    for (const u of [销售, 老板, 财务]) {
      await prisma.entProjectPayment.update({ where: { id }, data: { part: "原来的" } });
      expect(await 改(id, u), u.name).toEqual({ ok: true });
      expect(await 归们(), u.name).toEqual(["新加的"]);
    }
    // 主管自己当负责人的单
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 主管.id } });
    await prisma.entProjectPayment.update({ where: { id }, data: { part: "原来的" } });
    忘掉企业版范围();
    expect(await 改(id, 主管)).toEqual({ ok: true });
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 销售.id } });
    忘掉企业版范围();
    // 确认过以后这几位也都不能改
    await prisma.entProjectPayment.update({ where: { id }, data: { part: "原来的", confirmedAt: new Date(T0) } });
    for (const u of [销售, 老板, 主管, 财务, 别人, 市场]) expect((await 改(id, u)).ok, u.name).toBe(false);
    expect(await 归们()).toEqual(["原来的"]);
  });

  it("财务确认过的不许改", async () => {
    const id = await 一笔();
    await prisma.entProjectPayment.update({ where: { id }, data: { confirmedAt: new Date(T0) } });
    expect((await 改(id)).ok).toBe(false);
    expect((await 归份())!.可改).toEqual([]);
  });

  it("进了没作废的结算批次不许改", async () => {
    const id = await 一笔();
    await prisma.entPlatformSettle.create({ data: { platform: "编造平台", currency: "CNY", items: { create: { projectId: 项目id } } } });
    expect(await 改(id)).toMatchObject({ ok: false, error: expect.stringContaining("结算批次") });
    expect(await 归们()).toEqual(["原来的"]);
    expect(await 日志()).toBe(0);
  });
});

describe("登记到冲段走通", () => {
  it("老单加 200、收 200：加量款不再显示还差 200", async () => {
    await 造单({ 加: 200 });
    expect(await 以(销售, () => 存付款阶段(销售, 项目id, [{ name: "加量款", amount: 200, beforeShip: true }], { 现在: new Date(T0) }))).toEqual({ ok: true });
    expect(await 记(200, "新加的")).toMatchObject({ ok: true });
    const [{ id }] = await prisma.entProjectPayment.findMany({ where: { projectId: 项目id } });
    expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true });
    expect((await 以(财务, () => 付款情况(财务, 项目id)))!.按币[0].发货前).toMatchObject({ 还差: 0, 款齐: true });
  });
});
