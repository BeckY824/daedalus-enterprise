/**
 * T-1479：负责人停用后，单独给 TA 设的底价比例、溢价比例照样用；卡片预估取的业务线和固定时一样。
 * 数据都是编的；时间用固定基准毫秒，不代表哪一天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 确认结算, 撤销确认结算 } from "@/packs/finance/lib/settle-write";
import { 提成比例键 } from "@/packs/finance/lib/commission";
import { 读项目提成 } from "@/packs/finance/lib/commission-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 财务: 人, 销管: 人, 甲: 人, 乙: 人, 丙: 人, 丙管: 人;
let pid = "", 客户id = "";
const 基 = 1_700_013_600_000, 时 = (分: number) => new Date(基 + 分 * 60_000);
const 比例键 = "entCommissionRatesByUser";
const 造人 = async (key: string, name: string, bizRole: string, managerId?: string, role = "SALES"): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 写 = async (key: string, v: unknown) => { await setSetting(key, v); invalidateSettingsCache(); };
const 项 = () => prisma.project.findUniqueOrThrow({ where: { id: pid } });
const 行 = () => prisma.entCommission.findUniqueOrThrow({ where: { projectId: pid } });
const 固定数 = async () => (await 行()).fixedTotal;
const 确认 = async (分 = 1) => { const p = await 项(), c = await 行(); return 以(财务, () => 确认结算(财务, pid, { 结算金额: p.settleAmount!, 币种: p.settleCurrency!, 底价: c.basePrice }, 时(分))); };
const 卡 = async (u: 人) => { const p = await 项(); return (await 以(u, async () => 读项目提成(u, p, [乙.id], await 权限组织(), () => "", prisma)))!; };
const 停用甲 = async () => { await prisma.user.update({ where: { id: 甲.id }, data: { active: false } }); invalidateSettingsCache(); 忘掉企业版范围(); };

const 原财务 = [...开票列表财务];
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(基) });
  await resetDb();
  invalidateSettingsCache(); 清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "director", undefined, "ADMIN");
  财务 = await 造人("fin", "测试财务", "admin");
  销管 = await 造人("mgr", "测试销管", "sales_mgr");
  丙管 = await 造人("mgr2", "测试丙管", "sales_mgr");
  甲 = await 造人("s1", "测试甲", "sales", 销管.id);
  乙 = await 造人("s2", "测试乙", "sales");
  丙 = await 造人("s3", "测试丙", "sales", 丙管.id);
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "", salesOwnerId: 甲.id } })).id;
  pid = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", brokerFee: 5000, otherFee: 0, settleAmount: 100000, settleCurrency: "CNY", settleStatus: "待确认" } })).id;
  await prisma.projectMember.create({ data: { projectId: pid, userId: 乙.id, inviteStatus: "JOINED" } });
  await prisma.entCommission.create({ data: { projectId: pid, basePrice: 70000, basePriceCurrency: "CNY", updatedById: 甲.id } });
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id);
  vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围();
});

const 内贸 = async () => {
  await prisma.entMember.update({ where: { userId: 甲.id }, data: { line: "内贸" } });
  const 套 = (底价比例: number, 溢价比例: number) => ({ 底价比例, 溢价比例 });
  await 写(提成比例键, { 内贸: 套(3, 40), 外贸: 套(2, 30), 不限: 套(2, 30) });
};

describe("T-1479 停用的负责人按本人单设的单一比例", () => {
  // 成交 100,000、底价 70,000；业务线默认 2% / 30% = 10,400
  it.each([
    ["两项都设", { 底价比例: 1, 溢价比例: 10 }, 3700],
    ["只设底价", { 底价比例: 3 }, 11100],
    ["只设溢价", { 溢价比例: 10 }, 4400],
  ])("%s：确认结算按本人比例固定，提成给固定时的负责人", async (_名, 单设, 合计) => {
    await 写(比例键, { [甲.id]: 单设 });
    await 停用甲();
    expect((await 卡(管)).预估?.合计).toBe(合计);
    expect(await 确认()).toMatchObject({ ok: true, 固定了提成: true });
    expect(await 行()).toMatchObject({ fixedTotal: 合计, fixedOwnerId: 甲.id });
  });

  it("内贸线停用负责人：卡片预估等于固定值", async () => {
    await 内贸();
    await 停用甲();
    // 70,000 × 3% + 30,000 × 40%
    expect((await 卡(管)).预估?.合计).toBe(14100);
    await 确认();
    expect(await 固定数()).toBe(14100);
  });

  it("固定前已交接：按接手人的比例，原负责人的不参与", async () => {
    await 写(比例键, { [甲.id]: { 底价比例: 1, 溢价比例: 10 }, [丙.id]: { 底价比例: 4, 溢价比例: 20 } });
    await 停用甲();
    await prisma.project.update({ where: { id: pid }, data: { ownerId: 丙.id } });
    await 确认();
    expect(await 行()).toMatchObject({ fixedTotal: 8800, fixedOwnerId: 丙.id });
  });

  it("停用后撤销确认再确认：金额不变", async () => {
    await 写(比例键, { [甲.id]: { 底价比例: 1, 溢价比例: 10 } });
    await 确认();
    const 前 = await 固定数();
    await 停用甲();
    expect(await 以(管, async () => 撤销确认结算(管, pid, "编造撤销", (await 项()).settleConfirmedAt!.getTime(), 时(2)))).toMatchObject({ ok: true });
    expect(await 固定数()).toBeNull();
    await 确认(3);
    expect([前, await 固定数()]).toEqual([3700, 3700]);
  });
});
