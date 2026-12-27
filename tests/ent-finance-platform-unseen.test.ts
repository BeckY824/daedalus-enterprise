/**
 * T-1282：财务名单里、看不到别人项目的账号，批次页列得出的平台单要办得完；名单外、非平台单、公海单照旧拒。
 * 数据都是编的；时间用注入的固定毫秒数。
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
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { 规则 } from "@/lib/enterprise/rules";
import * as 动 from "@/app/(app)/projects/[id]/finance/platform-actions";
import { 存开票意向, 提开票申请, 退回开票申请 } from "@/lib/project/finance-board/invoice-ask-db";
import { 存销售订单号 } from "@/lib/project/finance-board/order-no";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 外人: 人, 管: 人, 客户id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 今 = 北京日(new Date(T0));
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director");
  销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "sales");
  外人 = await 造人("s2", "SALES", "sales");
  mocks.user = { ...管 };
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  忘掉企业版范围();
  for (const k of ["finance-mgmt", "finance-board", "finance-proof", "invoice-by-amount"] as const) await 写能力开关(k, true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 项目 = async (名: string) => {
  const p = await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同" } });
  忘掉企业版范围();
  return p.id;
};
const 成 = async <T extends { ok: boolean; error?: string }>(r: Promise<T>): Promise<T> => { const x = await r; expect(x.error).toBeUndefined(); return x; };
const 平台单 = async (额: number) => {
  const id = await 项目(`编造订单${额}`);
  await 成(以(销售, () => 动.标平台单Action(id, true)));
  await 成(以(销售, () => 动.填订单金额Action(id, { amount: 额, currency: "CNY" })));
  return id;
};
const 建 = (u: 人, ids: string[]) => 以(u, () => 动.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: ids }));
const 结清标记 = async (id: string) => (await prisma.entProjectFinance.findUnique({ where: { projectId: id } }))?.actualSettledById ?? null;

describe("看不到项目的财务办平台结算批次", () => {
  it("建批→加单→开票→优惠→退货确认→到账确认→改留下→结清→撤到账→作废，全办得完", async () => {
    const 甲 = await 平台单(20), 乙 = await 平台单(10);
    expect(await 以(财务, () => prisma.project.count({ where: { id: { in: [甲, 乙] } } }))).toBe(0);
    const 批 = ((await 成(建(财务, [甲]))) as { id: string }).id;
    await 成(以(财务, () => 动.加订单Action(批, [乙])));
    await 成(以(财务, () => 动.填开票Action(批, 30, null)));
    await 成(以(财务, () => 动.填优惠Action(批, { amount: 1, 看到优惠: 0 })));
    await 成(以(财务, () => 动.确认优惠Action(批, 1)));
    await 成(以(销售, () => 动.填退货Action(批, 甲, 5, null)));
    await 成(以(财务, () => 动.确认退货Action(批, 甲, 5)));
    const 到 = ((await 成(以(财务, () => 动.登记到账Action(批, { amount: 20, currency: "CNY", paidAt: 今, 看到笔数: 0 })))) as { id: string }).id;
    await 成(以(财务, () => 动.确认到账Action(到)));
    const 看 = (await 以(财务, () => 动.读平台总账Action()))!.批次.find((x) => x.id === 批)!;
    await 成(以(财务, () => 动.结清批次Action(批, { 单数: 2, 应收: 看.应收, 已收: 看.已收 })));
    expect([await 结清标记(甲), await 结清标记(乙)]).toEqual([财务.id, 财务.id]);
    await 成(以(财务, () => 动.作废到账Action(到, "编造原因")));
    expect([await 结清标记(甲), await 结清标记(乙)]).toEqual([null, null]);
    await 成(以(财务, () => 动.作废批次Action(批, "编造原因")));
    expect((await prisma.entPlatformSettle.findUnique({ where: { id: 批 } }))!.status).toBe("已作废");
    // 整单取消后改留下：取消那一步只在项目页，这里直接造核过的状态
    await prisma.entProjectFinance.update({ where: { projectId: 乙 }, data: { cancelStatus: "已核", cancelKeepAmount: 3, cancelKeepCurrency: "CNY" } });
    await 成(以(财务, () => 动.改平台单留下金额Action(乙, { keep: 4, currency: "CNY", 看到留下: 3 })));
    expect((await prisma.entProjectFinance.findUnique({ where: { projectId: 乙 } }))!.cancelKeepAmount).toBe(4);
  });

  it("名单外照旧拒；看不到的非平台单给原话、一行不写；公海单照旧", async () => {
    const 甲 = await 平台单(20), 普通 = await 项目("编造普通单"), 池 = await 平台单(8);
    await prisma.project.update({ where: { id: 池 }, data: { pooledAt: new Date(T0) } });
    忘掉企业版范围();
    expect(await 建(外人, [甲])).toMatchObject({ ok: false, error: "只有财务能办这一步" });
    expect(await 建(财务, [甲, 普通])).toMatchObject({ ok: false, error: "项目不在了，或者你看不到它" });
    expect(await prisma.entPlatformSettle.count()).toBe(0);
    expect(await prisma.entPlatformSettleItem.count()).toBe(0);
    // 公海里的单照旧：公海项目人人看得到，改之前就进得了批
    await 成(建(财务, [池]));
  });

  it("开票待办：看不到项目也能退回", async () => {
    const 单 = await 项目("编造开票单");
    await 成(以(销售, () => 存开票意向(销售, 单, "要票")));
    const 申 = (await 成(以(销售, () => 提开票申请(销售, 单, { amount: 5, currency: "CNY", invoiceKind: "普票", taxRate: 13, title: "编造抬头", taxNo: "91000000000000000X" })))) as { ok: true; id?: string };
    const id = 申.id ?? (await prisma.entInvoiceRequest.findFirstOrThrow({ where: { projectId: 单 } })).id;
    await 成(以(财务, () => 退回开票申请(财务, id, "编造原因")));
  });

  it("总览：看不到项目也能填销售订单号；名单外照旧拒", async () => {
    const 单 = await 项目("编造填号单");
    await 成(以(财务, () => 存销售订单号(财务, 单, "编造-01", "")));
    expect((await prisma.entProjectFinance.findUnique({ where: { projectId: 单 } }))!.salesOrderNo).toBe("编造-01");
    expect(await 以(外人, () => 存销售订单号(外人, 单, "编造-02", "编造-01"))).toMatchObject({ ok: false });
    expect((await prisma.entProjectFinance.findUnique({ where: { projectId: 单 } }))!.salesOrderNo).toBe("编造-01");
  });
});
