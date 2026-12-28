/**
 * 合同全作废后应收按 0、各段照列（T-1289）。测试数据都是编的；时间用注入的固定毫秒数。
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
import { 确认回款 } from "@/lib/project/proof-db";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { 存付款阶段, 调平付款阶段, 阶段话, type 阶段输入 } from "@/lib/project/finance-board/stage-db";
import { 读应收 } from "@/lib/project/finance-board/stage-receivable";
import { 付款情况, 退多收 } from "@/lib/project/finance-board/stage-view-db";
import { 财务提醒扫一遍 } from "@/lib/project/finance-board/due-remind";
import { 建合同, 作废合同 } from "@/lib/project/contracts-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 项目id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", contractAmount: 50000, contractCurrency: "CNY" } })).id;
  忘掉企业版范围();
  for (const 键 of ["finance-mgmt", "finance-board", "finance-proof", "invoice-by-amount", "multi-contract"] as const) await 写能力开关(键, true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 段们 = () => prisma.entPaymentStage.findMany({ where: { projectId: 项目id, voidedAt: null }, orderBy: { sort: "asc" } });
const 金额 = async () => (await 段们()).map((s) => s.amount);
/** T0 后第 n 天的北京白天（提醒 9 点后才扫） */
const 第 = (n: number) => new Date(T0 + n * 天 + 9 * 3_600_000);
const 到期 = 北京日(第(20));
const 两段: 阶段输入[] = [{ name: "首款", amount: 30000, beforeShip: true, dueDate: 到期 }, { name: "尾款", amount: 20000, dueDate: 到期 }];
const 存 = async () => expect(await 以(销售, () => 存付款阶段(销售, 项目id, 两段, { 现在: new Date(T0) }))).toEqual({ ok: true });
const 签 = async (amount: number, kind = "主合同") => {
  const r = await 以(销售, () => 建合同(销售, 项目id, { kind, amount, currency: "CNY" }));
  if (!r.ok) throw new Error(r.error);
  return r.id;
};
const 废 = async (id: string) => expect(await 以(销售, () => 作废合同(销售, id, { 原因: "签错了" }))).toMatchObject({ ok: true });
const 收 = async (amount: number) => {
  const id = (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "CNY", amount, userId: 销售.id } })).id;
  expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true });
};
const 看 = async () => (await 以(财务, () => 付款情况(财务, 项目id)))!;
const 应收 = async () => { const r = await 读应收(prisma, 项目id); if (!r || r === "平台单") throw new Error("没读到应收"); return r.行们; };

describe("合同全作废后的应收", () => {
  it("从没建过合同行的老单：仍按项目合同金额", async () => {
    await 存();
    expect(await 应收()).toEqual([{ 币种: "CNY", 分: 5_000_000 }]);
    const r = await 看();
    expect(r.按币[0].合同总额).toBe(50000);
    expect(r.提示).toBeNull();
    expect(r.款齐).toBe(false);
  });
  it("一份合同作废、没收钱：应收 0、各段照列、不催款", async () => {
    const c = await 签(50000);
    await 存();
    expect(await 财务提醒扫一遍(第(20))).toBeGreaterThan(0);
    await 废(c);
    expect(await 应收()).toEqual([{ 币种: "CNY", 分: 0 }]);
    const r = await 看();
    expect(r.按币[0].合同总额).toBe(0);
    expect(await 金额()).toEqual([30000, 20000]);
    expect(await 财务提醒扫一遍(第(27))).toBe(0);
  });
  it("作废、已收 3 万：段还在，写「合同已作废」，可退 3 万", async () => {
    const c = await 签(50000);
    await 存();
    await 收(30000);
    await 废(c);
    const r = await 看();
    expect(await 金额()).toEqual([30000, 20000]);
    expect(r.提示).toBe(阶段话.合同已作废);
    expect(r.按币[0].多收?.金额).toBe(30000);
    expect(r.款齐).toBeNull(); // 收过钱的转人工看，不自动放行
    expect(await 以(财务, () => 退多收(财务, 项目id, "CNY", new Date(T0)))).toEqual({ ok: true });
    expect((await prisma.entRefund.findMany({ where: { projectId: 项目id } })).map((x) => x.amount)).toEqual([30000]);
  });
  it("作废后重签：按新合同", async () => {
    const c = await 签(50000);
    await 存();
    await 废(c);
    await 签(40000);
    expect(await 应收()).toEqual([{ 币种: "CNY", 分: 4_000_000 }]);
    const r = await 看();
    expect(r.提示).toBeNull();
    expect(r.按币[0].合同总额).toBe(40000);
    expect((await 金额()).reduce((n, x) => n! + x!, 0)).toBe(40000);
  });
  it("只剩减款（还有生效的合同行）：应收按 0，不写「合同已作废」", async () => {
    await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "补充协议", amount: -100, currency: "CNY", createdById: 销售.id } });
    expect(await 应收()).toEqual([{ 币种: "CNY", 分: 0 }]);
    expect((await 看()).提示).toBeNull();
  });
  it.each(["已结算", "已取消"] as const)("%s的单合同全作废：应收照结算数 / 留下的数", async (怎么) => {
    const c = await 签(50000);
    await 存();
    if (怎么 === "已结算") {
      await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "已确认", settleAmount: 45000, settleCurrency: "CNY" } });
    } else {
      await prisma.entProjectFinance.upsert({ where: { projectId: 项目id }, create: { projectId: 项目id, cancelStatus: "已核", cancelKeepAmount: 8000, cancelKeepCurrency: "CNY" }, update: { cancelStatus: "已核", cancelKeepAmount: 8000, cancelKeepCurrency: "CNY" } });
    }
    await 废(c);
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect(await 应收()).toEqual([{ 币种: "CNY", 分: 怎么 === "已结算" ? 4_500_000 : 800_000 }]);
    expect((await 看()).提示).not.toBe(阶段话.合同已作废);
  });
  it("合同全作废、没收到钱：照样拒放行", async () => {
    const c = await 签(50000);
    await 存();
    await 废(c);
    expect((await 看()).款齐).toBe(false);
  });
});
