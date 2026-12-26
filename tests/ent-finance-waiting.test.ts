/**
 * 财务板块「没人处理」（T-1056，方案二-15）：五类待办满 1 / 2 个整工作日、打开前的老待办从打开起算、名单空着给系统管理员、关着不查。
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
import { 指定人键 } from "@/lib/enterprise/finance-people-core";

const T0 = 1_900_000_000_000, 时 = 3_600_000, 天 = 24 * 时;
/** T0 + n 天的北京 10:46（T0 本身是周一凌晨） */
const 第 = (n: number) => new Date(T0 + n * 天 + 9 * 时);
const 零点 = (n: number) => new Date(`${北京日(第(n))}T00:00:00+08:00`);
let 管: string, 上级: string, 销售: string, 财务: string, 客户id: string, 项目id: string;

const 造人 = async (key: string, role: string, bizRole: string, managerId?: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return u.id;
};
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
const 建项目 = async (name: string) => (await prisma.project.create({ data: { name, customerId: 客户id, ownerId: 销售, creatorId: 销售, phase: "订单", node: "签订合同", contractAmount: 1000, contractCurrency: "CNY" } })).id;
const 记号 = (userId: string) => prisma.entNotice.findMany({ where: { userId, dedupeKey: { startsWith: "dueitem:fin:wait:" } }, orderBy: [{ createdAt: "asc" }, { dedupeKey: "asc" }] });
const 题 = async (u: string) => (await 记号(u)).map((r) => r.title).sort();

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 上级 = await 造人("boss", "SALES", "sales");
  销售 = await 造人("s1", "SALES", "sales", 上级); 财务 = await 造人("fin", "SALES", "admin");
  开票列表财务.add(财务);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售 } })).id;
  项目id = await 建项目("编造订单一");
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(第(-30));
  invalidateSettingsCache();
});
afterEach(() => { 开票列表财务.delete(财务); vi.unstubAllEnvs(); vi.restoreAllMocks(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });


/** 五类各造一条，都是第 n 天挂上的 */
async function 造五类(n: number, 发起人 = 销售) {
  const at = 第(n), 时间 = { createdAt: at, updatedAt: at };
  const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: at, currency: "CNY", amount: 500, userId: 销售, createdAt: at } });
  await prisma.entInvoiceRequest.create({ data: { projectId: 项目id, title: "编造抬头", invoiceKind: "普票", amount: 500, currency: "CNY", byUserId: 销售, ...时间 } });
  await prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId: 款.id, amount: 100, currency: "CNY", byUserId: 发起人, ...时间 } });
  await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "改金额", reason: "编造原因", byUserId: 发起人, ...时间 } });
  await prisma.entShipment.create({ data: { projectId: 项目id, status: "待放行", requestedAt: at, ...时间 } });
}
const 五题 = ["开票申请等处理", "到账等确认", "退款等确认", "改合同等审", "发货等放行"].map((x) => `${x}：编造订单一`).sort();

describe("没人处理", () => {
  it("财务身份的提醒直达财务页：都到待办页签、带上是哪一条", async () => {
    await 造五类(0);
    await 财务提醒扫一遍(第(2)); await 财务提醒扫一遍(第(3));
    // T-1237 起链接带 todo=<类>:<编号>，点开定位到那一条（开票的也走待办页签）
    const 条 = { 开票申请: ["开票", await prisma.entInvoiceRequest.findFirstOrThrow()], 到账: ["到账", await prisma.entProjectPayment.findFirstOrThrow()], 退款: ["退款", await prisma.entRefund.findFirstOrThrow()], 改合同: ["合同", await prisma.entContractChange.findFirstOrThrow()], 发货: ["放行", await prisma.entShipment.findFirstOrThrow()] } as const;
    const 去 = (题: string) => { const [, [类, 行]] = Object.entries(条).find(([头]) => 题.startsWith(头))!; return `/invoicing?tab=${encodeURIComponent("待办")}&todo=${encodeURIComponent(`${类}:${行.id}`)}`; };
    for (const u of [财务, 管]) {
      const 行 = await 记号(u);
      expect(行.map((r) => r.title).sort()).toEqual(五题);
      expect(行.map((r) => r.link)).toEqual(行.map((r) => 去(r.title)));
    }
  });
  it("满 1 个工作日提醒财务，满 2 个提醒系统管理员；重跑不重发，不带金额，不自动通过", async () => {
    await 造五类(0);
    expect(await 财务提醒扫一遍(第(1))).toBe(0);
    await 财务提醒扫一遍(第(2)); await 财务提醒扫一遍(第(2));
    expect(await 题(财务)).toEqual(五题);
    expect(await 题(管)).toEqual([]);
    await 财务提醒扫一遍(第(3)); await 财务提醒扫一遍(第(4));
    expect(await 题(管)).toEqual(五题);
    expect(await 题(财务)).toEqual(五题);
    expect(await 题(销售)).toEqual([]);
    for (const r of [...await 记号(财务), ...await 记号(管)]) expect(`${r.title}${r.body}`).not.toMatch(/500|100|CNY/);
    expect(await prisma.entShipment.count({ where: { status: "待放行" } })).toBe(1);
    expect(await prisma.entRefund.count({ where: { status: "待确认" } })).toBe(1);
  });
  it("办过了的不发；周末不算工作日", async () => {
    await 造五类(4);
    await prisma.entShipment.updateMany({ data: { status: "已放行" } });
    expect(await 财务提醒扫一遍(第(7))).toBe(0);
    await 财务提醒扫一遍(第(8));
    expect(await 题(财务)).toEqual(五题.filter((x) => !x.startsWith("发货")));
  });
  it("打开前就挂着的，从打开那一刻起数工作日", async () => {
    await 造五类(0);
    await prisma.setting.deleteMany({ where: { key: "enterprise.finance_board_since" } });
    invalidateSettingsCache();
    await 记启用时间(第(14));
    invalidateSettingsCache();
    expect(await 财务提醒扫一遍(第(14))).toBe(0);
    expect(await 财务提醒扫一遍(第(15))).toBe(0);
    expect(await 财务提醒扫一遍(第(16))).toBe(4);
    // 打开前登记的回款不催
    expect(await 题(财务)).toEqual(五题.filter((t) => !t.startsWith("到账")));
    // 打开后登记的照催
    await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: 第(14), currency: "CNY", amount: 200, userId: 销售, createdAt: 第(15) } });
    await 财务提醒扫一遍(第(17));
    expect(await 题(财务)).toEqual(五题);
  });
  it("财务名单空着：直接给系统管理员", async () => {
    await setSetting(指定人键, { 财务: [] });
    await setSetting(可标已开票键, []);
    开票列表财务.delete(财务);
    忘掉企业版范围();
    await 造五类(0);
    await 财务提醒扫一遍(第(2));
    expect(await 题(管)).toEqual(五题);
    expect(await 题(财务)).toEqual([]);
  });
  it("财务自己发起的退款、改合同不催自己，只有一位财务时转系统管理员", async () => {
    await 造五类(0, 财务);
    await 财务提醒扫一遍(第(2));
    expect(await 题(财务)).toHaveLength(3);
    expect(await 题(管)).toEqual(["改合同等审：编造订单一", "退款等确认：编造订单一"]);
  });
  it("先提后备好：从备好那天起算，不是一送到财务就说等了几天", async () => {
    await prisma.entShipment.create({ data: { projectId: 项目id, status: "待放行", requestedAt: 第(0), readyAt: 第(7), createdAt: 第(0), updatedAt: 第(7) } });
    expect(await 财务提醒扫一遍(第(8))).toBe(0);
    await 财务提醒扫一遍(第(9));
    expect(await 题(财务)).toEqual(["发货等放行：编造订单一"]);
    expect(await 题(管)).toEqual([]);
  });
  it("标了异常结局的单不提醒财务放行", async () => {
    await prisma.entShipment.create({ data: { projectId: 项目id, status: "待放行", requestedAt: 第(0), createdAt: 第(0), updatedAt: 第(0) } });
    await prisma.project.update({ where: { id: 项目id }, data: { result: "异常状态" } });
    expect(await 财务提醒扫一遍(第(2))).toBe(0);
  });
});
