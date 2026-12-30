/**
 * 财务界面-12 剩余（T-1056）：预计发货日前 2 天提醒生产和发运；发票原件一票跨负责人只给财务和系统管理员。
 * 数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 规则 } from "@/lib/enterprise/rules";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { 财务提醒扫一遍 } from "@/packs/finance/lib/board/due-remind";
import { 认凭证挂件, 列凭证附件 } from "@/packs/finance/lib/proof-db";
import { 凭证卡数据of } from "@/packs/finance/lib/proof-card-db";
import { 权限组织 } from "@/lib/enterprise/org";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const T0 = 1_900_000_000_000, 时 = 3_600_000, 天 = 24 * 时;
/** T0 + n 天的北京 10:46 */
const 第 = (n: number) => new Date(T0 + n * 天 + 9 * 时);
const 零点 = (n: number) => new Date(`${北京日(第(n))}T00:00:00+08:00`);
let 管: 人, 上级: 人, 甲主: 人, 乙主: 人, 财务: 人, 生产: 人, 发运: 人, 客户id = "", 甲 = "", 甲二 = "", 乙 = "";

const 造人 = async (key: string, role: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); 忘掉企业版范围(); };
const 名单 = (生: string[], 运: string[]) => setSetting(指定人键, { 财务: [财务.id], 生产: 生, 发运: 运 });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 上级 = await 造人("boss", "SALES", "manager");
  甲主 = await 造人("s1", "SALES", "sales", 上级.id); 乙主 = await 造人("s2", "SALES", "sales", 上级.id);
  财务 = await 造人("fin", "SALES", "admin"); 生产 = await 造人("make", "SALES", "sales"); 发运 = await 造人("send", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 甲主.id } })).id;
  const 造单 = async (name: string, ownerId: string) => (await prisma.project.create({ data: { name, customerId: 客户id, ownerId, creatorId: ownerId, phase: "订单", node: "生产备货", contractAmount: 1000, contractCurrency: "CNY" } })).id;
  甲 = await 造单("编造订单甲", 甲主.id); 甲二 = await 造单("编造订单甲二", 甲主.id); 乙 = await 造单("编造订单乙", 乙主.id);
  await 开(true);
  await 名单([生产.id], [发运.id]);
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); vi.restoreAllMocks(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("预计发货日前 2 天", () => {
  const 单 = (projectId: string, n: number, 更多: Record<string, unknown> = {}) => prisma.entShipment.create({ data: { projectId, expectedAt: 零点(n), ...更多 } });
  const 题 = async (u: 人) => (await prisma.entNotice.findMany({ where: { userId: u.id, dedupeKey: { startsWith: "dueitem:fin:ship-due:" } }, orderBy: { createdAt: "asc" } })).map((r) => `${r.title}|${r.body}`);
  const 扫 = async (n: number) => { vi.setSystemTime(第(n)); await 财务提醒扫一遍(第(n)); };

  it("提前 2 天提一次，生产和发运都收、不带金额；改了预计日重新算", async () => {
    const s = await 单(甲, 10);
    for (const n of [7, 8, 8, 9, 10, 11]) await 扫(n);
    expect(await 题(生产)).toEqual([`还有 2 天发货：编造订单甲|预计发货日 ${北京日(第(10))}`]);
    expect(await 题(发运)).toEqual(await 题(生产));
    expect(await 题(甲主)).toEqual([]);
    await prisma.entShipment.update({ where: { id: s.id }, data: { expectedAt: 零点(20) } });
    for (const n of [18, 19]) await 扫(n);
    expect(await 题(生产)).toHaveLength(2);
  });
  it("已发货、已取消、丢单、回收站、公海的不提；停用的不发", async () => {
    await 单(甲, 10, { status: "已发货", shippedAt: 第(1) }); await 单(甲, 10, { seq: 2, status: "已取消" });
    await 单(甲二, 10); await prisma.project.update({ where: { id: 甲二 }, data: { result: "丢单" } });
    await 单(乙, 10); await prisma.project.update({ where: { id: 乙 }, data: { pooledAt: 第(0) } });
    await 扫(8);
    expect(await 题(生产)).toEqual([]);
    await prisma.project.update({ where: { id: 乙 }, data: { pooledAt: null, deletedAt: 第(0) } });
    await 扫(8);
    expect(await 题(生产)).toEqual([]);
    await 看已删(() => prisma.project.update({ where: { id: 乙 }, data: { deletedAt: null } }));
    await prisma.user.update({ where: { id: 发运.id }, data: { active: false } });
    忘掉企业版范围();
    await 扫(8);
    expect(await 题(生产)).toHaveLength(1);
    expect(await 题(发运)).toEqual([]);
  });
  it("被财务不同意的先不催；改好再送、放行后照提", async () => {
    const s = await 单(甲, 10, { status: "不同意" });
    await 扫(8);
    expect(await 题(生产)).toEqual([]);
    await prisma.entShipment.update({ where: { id: s.id }, data: { status: "已放行" } });
    await 扫(9);
    expect(await 题(生产)).toHaveLength(1);
  });
  it("退回商机、标了异常的先不催：点开发货页也没有这一单", async () => {
    await 单(甲, 10);
    for (const data of [{ phase: "商机", node: "签订合同", result: null }, { phase: "订单", node: "生产备货", result: "项目停滞" }, { result: "其他异常" }]) {
      await prisma.project.update({ where: { id: 甲 }, data });
      await 扫(8);
      expect(await 题(生产)).toEqual([]);
    }
    await prisma.project.update({ where: { id: 甲 }, data: { result: null } });
    await 扫(9);
    expect(await 题(生产)).toHaveLength(1);
  });
  it("名单空不报错、不发", async () => {
    await 名单([], []); 忘掉企业版范围();
    await 单(甲, 10);
    await 扫(8);
    expect(await 题(生产)).toEqual([]);
  });
});

describe("发票原件", () => {
  let 序 = 0;
  const 票 = async (projectId: string, invoiceNo: string, orderCount: number | null) => (await prisma.entProjectInvoice.create({ data: { projectId, currency: "CNY", amount: 100, invoiceNo, orderCount, noHead: null } })).id;
  const 件 = async (projectId: string, invoiceId: string) => prisma.attachment.create({ data: { projectId, invoiceId, name: "编造.pdf", mime: "application/pdf", size: 1, sha256: `x${++序}` } });
  /** 能下 = 直链判断和列表判断都放行 */
  const 能下 = async (u: 人, a: { id: string; invoiceId: string | null }) => {
    const 直 = await 以(u, () => 认凭证挂件(a, false));
    const 列 = await 以(u, () => 列凭证附件(u, { invoiceId: a.invoiceId! }));
    expect(列.ok).toBe(!("错" in 直!));
    if ("错" in 直!) expect(直.状态).toBe(404);
    return !("错" in 直!);
  };

  it("一票跨负责人：只有财务和系统管理员；整张都是自己的单，负责人能下", async () => {
    const a = await 件(甲, await 票(甲, "BZ001", 2)); await 票(乙, "BZ001", 2);
    const b = await 件(甲, await 票(甲, "BZ002", 2)); await 票(甲二, "BZ002", 2);
    expect([await 能下(财务, a), await 能下(管, a), await 能下(甲主, a), await 能下(上级, a)]).toEqual([true, true, false, false]);
    expect([await 能下(财务, b), await 能下(甲主, b), await 能下(乙主, b)]).toEqual([true, true, false]);
  });
  it("看不了原件的人：卡上不给看附件，但写明找财务；没传过附件的不写", async () => {
    await 件(甲, await 票(甲, "BZ011", 2)); await 票(乙, "BZ011", 2); await 票(甲, "BZ012", null);
    const 卡 = async (u: 人) => 以(u, async () => {
      const p = await prisma.project.findUniqueOrThrow({ where: { id: 甲 } });
      return (await 凭证卡数据of(u, await 权限组织(), p as never))?.发票卡.发票们.map((i) => [i.附件数, !!i.原件找财务]);
    });
    expect(await 卡(甲主)).toEqual([[0, true], [0, false]]);
    expect(await 卡(财务)).toEqual([[1, false], [0, false]]);
  });
  it("声明含几单还没录齐的，先只给财务；单张的照旧", async () => {
    const a = await 件(甲, await 票(甲, "BZ003", 2));
    const b = await 件(甲, await 票(甲, "BZ004", null));
    expect([await 能下(甲主, a), await 能下(财务, a), await 能下(甲主, b)]).toEqual([false, true, true]);
  });
  it("财务板块关着照旧：跨负责人的负责人照样能下", async () => {
    const a = await 件(甲, await 票(甲, "BZ005", 2)); await 票(乙, "BZ005", 2);
    await 开(false);
    expect("错" in (await 以(甲主, () => 认凭证挂件(a, false)))!).toBe(false);
  });
});
