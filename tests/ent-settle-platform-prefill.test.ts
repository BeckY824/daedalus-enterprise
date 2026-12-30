/* 平台单结算金额默认带订单金额减这一单的退货（T-1162）。数据都是编的；时间用注入的固定毫秒数 */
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
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 结算格of } from "@/packs/finance/lib/settle-card";
import { 读组织 as 权限组织 } from "@/lib/enterprise/org";
import * as 动 from "@/packs/finance/ui/projects/id/finance/platform-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 别人: 人, 主管: 人, 只读: 人, 财务: 人, 管: 人, 生产: 人, 发运: 人, 客户id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 今 = 北京日(new Date(T0));
const 造人 = async (key: string, role: string, bizRole: string, 补: Record<string, unknown> = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...补 } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director");
  主管 = await 造人("up", "MANAGER", "sales_mgr");
  销售 = await 造人("s1", "SALES", "sales", { managerId: 主管.id });
  别人 = await 造人("s2", "SALES", "sales");
  只读 = await 造人("ro", "SALES", "admin");
  财务 = await 造人("fin", "SALES", "admin");
  生产 = await 造人("pd", "SALES", "sales"); 发运 = await 造人("sh", "SALES", "sales");
  mocks.user = { ...管 };
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  await prisma.projectExceptionCategory.createMany({ data: [{ id: "dispute-cancel", name: "纠纷取消" }, { id: "void", name: "作废" }] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 项目 = async (名 = "编造订单", 补: Record<string, unknown> = {}) => {
  const p = await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", ...补 } });
  忘掉企业版范围();
  return p.id;
};
const 成 = async <T extends { ok: boolean; error?: string }>(r: Promise<T>): Promise<T> => { const x = await r; expect(x.error).toBeUndefined(); return x; };
/** 单位万：订单金额按「万」原样当元存，算法不看单位 */
const 平台单 = async (额: number, 币 = "CNY", 名?: string, 补: Record<string, unknown> = {}) => {
  const id = await 项目(名 ?? `编造订单${额}`, 补);
  await 成(以(销售, () => 动.标平台单Action(id, true)));
  await 成(以(销售, () => 动.填订单金额Action(id, { amount: 额, currency: 币 })));
  return id;
};
const 建批 = async (ids: string[], 补: Record<string, unknown> = {}) => (await 成(以(财务, () => 动.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: ids, ...补 })))) as { ok: true; id: string };
const 笔数 = (批: string) => prisma.entPlatformReceipt.count({ where: { settleId: 批 } });
const 财务格 = async (id: string, u: 人 = 财务) => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id } });
  return 以(u, async () => 结算格of(u, await 权限组织(), p, () => null, false, prisma));
};
const 订单单 = { phase: "订单" };

describe("平台单结算金额默认值", () => {
  it("没进批次、没退货：带订单金额，不落库", async () => {
    const id = await 平台单(20, "CNY", undefined, 订单单);
    expect((await 财务格(id))!.预填).toEqual({ 金额: 20, 币种: "CNY", 订单金额: 20, 退货: 0, 待确认退货: 0 });
    expect((await 财务格(id))!.金额).toBeNull();
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).settleAmount).toBeNull();
  });
  it("进了批次有退货：财务确认了才减；改订单金额、退货后再读带新数", async () => {
    const id = await 平台单(20, "CNY", undefined, 订单单);
    await 成(以(销售, () => 动.填订单金额Action(id, { amount: 30, currency: "CNY", 看到金额: 20, 看到币种: "CNY" })));
    expect((await 财务格(id))!.预填!.金额).toBe(30);
    const b = await 建批([id]);
    await 成(以(销售, () => 动.填退货Action(b.id, id, 5)));
    expect((await 财务格(id))!.预填).toMatchObject({ 金额: 30, 退货: 0, 待确认退货: 5 });
    await 成(以(财务, () => 动.确认退货Action(b.id, id, 5)));
    expect((await 财务格(id))!.预填).toEqual({ 金额: 25, 币种: "CNY", 订单金额: 30, 退货: 5, 待确认退货: 0 });
  });
  it("订单金额空：不带，不当 0；外币按订单币种带", async () => {
    const 空单 = await 项目("编造空单", 订单单);
    await 成(以(销售, () => 动.标平台单Action(空单, true)));
    expect(await 财务格(空单)).not.toHaveProperty("预填");
    const 外 = await 平台单(100, "USD", "编造外币单", 订单单);
    expect((await 财务格(外))!.预填).toMatchObject({ 金额: 100, 币种: "USD" });
  });
  it("已填过、已确认、不能填的人、非平台单：没有这个键", async () => {
    const id = await 平台单(20, "CNY", undefined, 订单单);
    expect(await 财务格(id, 销售)).not.toHaveProperty("预填");
    await prisma.project.update({ where: { id }, data: { settleAmount: 7, settleCurrency: "CNY", settleStatus: "待确认" } });
    expect(await 财务格(id)).not.toHaveProperty("预填");
    await prisma.project.update({ where: { id }, data: { settleStatus: "已确认" } });
    expect(await 财务格(id)).not.toHaveProperty("预填");
    expect(await 财务格(await 项目("编造普通单", 订单单))).not.toHaveProperty("预填");
  });
  it("财务板块关着：没有这个键", async () => {
    const id = await 平台单(20, "CNY", undefined, 订单单);
    await 开(false);
    expect(await 财务格(id)).not.toHaveProperty("预填");
  });
});
