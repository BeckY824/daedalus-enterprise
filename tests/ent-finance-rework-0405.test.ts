/**
 * 财务界面 04＋05 返修（T-1056）：取消时刻按进度记录算、公海里的单先领取、回款行和段的已冲对得上，外加作废发票 / 外币结算 / 老单 / 切换视角 / 回收站。
 * 数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 票: new Map<string, string>() }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
// 只有切换视角那条给 cookie；别的用例照脚本环境（取 cookie 抛错 = 不套可见范围）
const 要票 = () => { if (!mocks.票.size) throw new Error("outside a request scope"); };
vi.mock("next/headers", () => ({ headers: async () => { 要票(); return new Headers(); }, cookies: async () => (要票(), { get: (n: string) => (mocks.票.has(n) ? { name: n, value: mocks.票.get(n)! } : undefined), set: (n: string, v: string) => void mocks.票.set(n, v), delete: (n: string) => void mocks.票.delete(n) }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认回款 } from "@/lib/project/proof-db";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { 付款情况 } from "@/lib/project/finance-board/stage-view-db";
import { 读应收 } from "@/lib/project/finance-board/stage-receivable";
import { 退款话 } from "@/lib/project/finance-board/refund-db";
import { 登记话 } from "@/lib/project/finance-board/refund-new";
import { 取消话 } from "@/lib/project/finance-board/cancel-db";
import { 读退款卡 } from "@/lib/project/finance-board/refund-card";
import { execFileSync } from "node:child_process";
import { 读财务待办 } from "@/lib/project/finance-board/board-todo";
import { 读财务总览 } from "@/lib/project/finance-board/board-sum";
import { 存付款阶段 } from "@/lib/project/finance-board/stage-db";
import * as 动 from "@/app/(app)/projects/[id]/finance/refund-actions";
import { 改节点 } from "@/lib/project/db";
import { 改冲抵Action, 存付款阶段Action } from "@/app/(app)/projects/[id]/finance/stage-actions";
import { 读付款阶段卡 } from "@/lib/project/finance-board/stage-card";
import { 退多收, 转抵多收 } from "@/lib/project/finance-board/stage-view-db";
import { 老单吗 } from "@/lib/project/finance-board/stage-db";
import { 是待核取消 } from "@/lib/project/finance-board/cancel-pending";
import { SignJWT } from "jose";
import { readSecret } from "@/lib/secret";
import { 开始视图 } from "@/app/(app)/view-as-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 别人: 人, 项目id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean | undefined) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 别人 = await 造人("s2", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", contractAmount: 1000, contractCurrency: "CNY" } })).id;
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天)); // 默认是开通后的新单
  invalidateSettingsCache();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 到账 = async (amount: number) => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "CNY", amount, userId: 销售.id } })).id;
const 确认 = async (amount: number) => { const id = await 到账(amount); expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true }); return id; };
const 登记 = (u: 人, paymentId: string, amount: number, 变更?: string) => 以(u, () => 动.发起退款Action(项目id, { paymentId, amount, currency: "CNY", reason: "客户多付了", contractChangeId: 变更 }));
const 单们 = () => prisma.entRefund.findMany({ where: { projectId: 项目id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const 卡 = (u: 人) => 以(u, () => 读退款卡(u as never, 项目id));
const 应收 = () => 以(财务, async () => { const r = await 读应收(prisma as never, 项目id); return r && r !== "平台单" ? r.行们?.[0]?.分 : r; });
const 已收 = async () => (await 以(财务, () => 付款情况(财务, 项目id)))!.按币[0].已收;
const 取消项目 = async () => {
  await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "纠纷取消", sort: 0 } });
  await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货", result: "异常状态", exceptionCategoryId: "dispute-cancel", closedAt: new Date(T0) } });
};

describe("返修三条", () => {
  it("1 打开前项目停滞、打开后改成纠纷取消：财务要能确认取消", async () => {
    await prisma.projectExceptionCategory.createMany({ data: [{ id: "stalled", name: "项目停滞", sort: 1 }, { id: "dispute-cancel", name: "纠纷取消", sort: 0 }] });
    await 确认(1300);
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货", result: "异常状态", exceptionCategoryId: "stalled", closedAt: new Date(T0 - 3 * 天) } });
    expect(await 以(销售, () => 改节点(销售 as never, 项目id, { phase: "订单", node: "生产备货", result: "异常状态" } as never, { categoryId: "dispute-cancel" }))).toMatchObject({ ok: true });
    await prisma.projectNodeLog.updateMany({ where: { projectId: 项目id }, data: { at: new Date(T0) } });
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: 200 }))).toEqual({ ok: true });
  });
  it("2 公海里的单不能确认取消、改留下金额", async () => {
    await 取消项目(); await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: new Date(T0) } }); 忘掉企业版范围();
    expect.soft((await 卡(财务))?.取消?.能确认 ?? false).toBe(false);
    expect.soft(await 以(财务, () => 动.确认取消Action(项目id, { keep: 900 }))).toMatchObject({ ok: false });
    expect.soft(await 以(财务, () => 动.改留下金额Action(项目id, { keep: 800 }))).toMatchObject({ ok: false });
  });
  it("2b 公海里的单：存付款阶段、改冲抵、退多收、转抵都先领取，卡上没有钮，一行不写", async () => {
    await 以(销售, () => 存付款阶段Action(项目id, [{ name: "甲", amount: 1000 }] as never));
    const B = await 确认(1300), 甲 = (await prisma.entPaymentStage.findFirstOrThrow({ where: { projectId: 项目id } })).id;
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: new Date(T0) } }); 忘掉企业版范围();
    const 拒 = { ok: false, error: "公海里的项目不能改" };
    expect(await 以(财务, () => 存付款阶段Action(项目id, [{ id: 甲, name: "改名", amount: 1000 }] as never))).toEqual(拒);
    expect(await 以(财务, () => 改冲抵Action(B, [{ stageId: 甲, amount: 500 }]))).toEqual(拒);
    expect(await 以(财务, () => 退多收(财务, 项目id, "CNY"))).toEqual(拒);
    expect(await 以(财务, () => 转抵多收(财务, 项目id, "CNY"))).toEqual(拒);
    expect(await 以(财务, () => 读付款阶段卡(财务 as never, 项目id))).toMatchObject({ 能改: false, 能冲: false, 能选多收: false, 退款: null });
    expect(await prisma.entRefund.count()).toBe(0);
    expect((await prisma.entPaymentStage.findUniqueOrThrow({ where: { id: 甲 } })).name).toBe("甲");
  });
  it("3 手改过冲抵再取消：回款行写的冲抵合计要等于各段已冲合计", async () => {
    await 以(销售, () => 存付款阶段Action(项目id, [{ name: "甲", amount: 300 }, { name: "乙", amount: 700 }] as never));
    const B = await 确认(700), 乙 = (await prisma.entPaymentStage.findFirstOrThrow({ where: { projectId: 项目id, name: "乙" } })).id;
    expect(await 以(财务, () => 改冲抵Action(B, [{ stageId: 乙, amount: 700 }]))).toEqual({ ok: true });
    await 取消项目(); expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: 200 }))).toEqual({ ok: true });
    const k = (await 以(财务, () => 读付款阶段卡(财务 as never, 项目id)))!;
    expect(k.回款.flatMap((r) => r.冲).reduce((n, x) => n + x.amount, 0)).toBe(k.段们.reduce((n, s) => n + s.已冲, 0));
    expect(k.回款.map((r) => r.冲.reduce((n, x) => n + x.amount, 0) + r.已退 + r.没冲到)).toEqual([700]);
    expect(k.回款[0].没冲到).toBe(500);
  });
  it("3b 手改过的那笔整笔退掉：行上不再写冲到段，写已退", async () => {
    await 以(销售, () => 存付款阶段Action(项目id, [{ name: "甲", amount: 300 }, { name: "乙", amount: 700 }] as never));
    const A = await 确认(300), 甲 = (await prisma.entPaymentStage.findFirstOrThrow({ where: { projectId: 项目id, name: "甲" } })).id;
    expect(await 以(财务, () => 改冲抵Action(A, [{ stageId: 甲, amount: 300 }]))).toEqual({ ok: true });
    await 取消项目(); expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: 200 }))).toEqual({ ok: true });
    await 确认(200);
    expect(await 登记(财务, A, 100)).toMatchObject({ ok: true });
    expect(await 以(财务, async () => 动.确认退款((await 单们())[0].id))).toMatchObject({ ok: true });
    const k = (await 以(财务, () => 读付款阶段卡(财务 as never, 项目id)))!;
    expect(k.回款.flatMap((r) => r.冲).reduce((n, x) => n + x.amount, 0)).toBe(k.段们.reduce((n, s) => n + s.已冲, 0));
    for (const r of k.回款) expect(r.冲.reduce((n, x) => n + x.amount, 0) + r.已退 + r.没冲到).toBe(r.amount);
    expect(k.回款.find((r) => r.id === A)!.已退).toBe(100);
  });
  it("1b 打开前就取消的：之后改备注、换成作废都不算；打开后改回进行中再取消才算", async () => {
    await 确认(100); await 取消项目();
    const 记 = (天数: number, toResult: string | null, categoryId: string | null) => prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 销售.id, at: new Date(T0 + 天数 * 天), toPhase: "订单", toNode: "生产备货", toResult, categoryId } });
    await prisma.project.update({ where: { id: 项目id }, data: { closedAt: new Date(T0 - 3 * 天) } });
    await 记(-3, "异常状态", "dispute-cancel"); await 记(0, "异常状态", "dispute-cancel"); await 记(1, "异常状态", "void"); await 记(2, "异常状态", null);
    expect(await 是待核取消(项目id)).toBe(false);
    await 记(3, null, null); await 记(4, "异常状态", "dispute-cancel");
    expect(await 是待核取消(项目id)).toBe(true);
  });
});

describe("审查没跑到的：确认取消、存付款阶段各走一遍", () => {
  const 存段 = (amount: number, currency = "CNY") => 以(财务, () => 存付款阶段Action(项目id, [{ name: "尾款", amount, currency }] as never));
  const 走通 = async (keep: number, currency = "CNY") => {
    await 取消项目();
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep }))).toEqual({ ok: true });
    expect(await 存段(keep, currency)).toEqual({ ok: true });
  };
  it("作废发票", async () => {
    await prisma.entProjectInvoice.create({ data: { projectId: 项目id, currency: "CNY", amount: 500, voidedAt: new Date(T0) } });
    await 走通(200);
  });
  it("外币结算", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { createdAt: new Date(T0), settleStatus: "已确认", settleAmount: 150, settleCurrency: "USD" } });
    await 走通(100, "USD");
    expect((await prisma.entProjectFinance.findUniqueOrThrow({ where: { projectId: 项目id } })).cancelKeepCurrency).toBe("USD");
  });
  it("老单", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { signDate: new Date(T0 - 10 * 天) } });
    expect(await 以(财务, () => 老单吗(项目id))).toBe(true);
    await 取消项目();
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: 200 }))).toEqual({ ok: true });
    // 老单没有启用后那一份：不校验合计，照存
    expect(await 存段(200)).toEqual({ ok: true });
  });
  it("切换视角：两样都拒，一行不写", async () => {
    await 取消项目();
    mocks.票.set("crm_session", await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(管.id).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())));
    mocks.user = { ...管 }; 忘掉企业版范围();
    expect(await 开始视图(财务.id)).toEqual({ ok: true });
    忘掉企业版范围();
    const 拒 = { ok: false, error: expect.stringContaining("切换视图") };
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: 200 }))).toMatchObject(拒);
    expect(await 存段(1000)).toMatchObject(拒);
    mocks.票.clear(); 忘掉企业版范围();
    expect([await prisma.entProjectFinance.count({ where: { cancelStatus: "已核" } }), await prisma.entPaymentStage.count()]).toEqual([0, 0]);
  });
  it("回收站里的单：两样都拒，一行不写", async () => {
    await 取消项目(); await prisma.project.update({ where: { id: 项目id }, data: { deletedAt: new Date(T0) } }); 忘掉企业版范围();
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: 200 }))).toMatchObject({ ok: false });
    // 现有做法：回收站里的单存段是在按身份写那一层抛错，不是回话
    await expect(存段(1000)).rejects.toThrow("项目不在了");
    expect([await prisma.entProjectFinance.count({ where: { cancelStatus: "已核" } }), await prisma.entPaymentStage.count()]).toEqual([0, 0]);
  });
});
