/**
 * T-1396 丢单且有到账：财务核留下多少。数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", async (原) => ({ ...(await 原<object>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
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
import { 记启用时间, 启用时间键 } from "@/lib/project/finance-board/settings";
import { 付款情况 } from "@/lib/project/finance-board/stage-view-db";
import { 读应收 } from "@/lib/project/finance-board/stage-receivable";
import { 退款话 } from "@/lib/project/finance-board/refund-db";
import { 登记话 } from "@/lib/project/finance-board/refund-new";
import { 取消话 } from "@/lib/project/finance-board/cancel-db";
import { 读退款卡 } from "@/lib/project/finance-board/refund-card";
import { 读财务挂载 } from "@/app/(app)/projects/[id]/finance/load";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 读财务待办 } from "@/lib/project/finance-board/board-todo";
import * as 动 from "@/app/(app)/projects/[id]/finance/refund-actions";
import { 改项目节点, 看板推进预检 } from "@/app/(app)/projects/actions";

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
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "首款到账", contractAmount: 10000, contractCurrency: "CNY" } })).id;
  忘掉企业版范围();
  await 开(true);
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await 记启用时间(new Date(0)); // 默认是开通后的新单
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });


const 原位 = { phase: "商机", node: "首款到账" } as const;
const 丢 = async () => expect(await 以(销售, () => 改项目节点(项目id, { ...原位, result: "丢单" }, { 备注: "编造原因" }))).toMatchObject({ ok: true });
const 记到账 = async () => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "CNY", amount: 3000, userId: 销售.id } })).id;
const 认 = async (id: string) => expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true });
const 备款 = async () => { const id = await 记到账(); await 认(id); return id; };
const 退款 = (paymentId: string, amount: number) => 以(销售, () => 动.发起退款Action(项目id, { paymentId, amount, currency: "CNY", reason: "编造原因" }));
const 核 = (keep: number) => 以(财务, () => 动.确认取消Action(项目id, keep === 0 ? { keep, 清掉: true } : { keep }));
const 应收 = () => 以(财务, async () => { const r = await 读应收(prisma as never, 项目id); return r && r !== "平台单" ? r.行们?.[0]?.分 : r; });
const 待办 = () => 以(财务, async () => (await 读财务待办(财务 as never, new Date(T0)))!.取消.map((x) => x.id));
const 卡 = () => 以(财务, () => 读退款卡(财务 as never, 项目id));
const 框 = () => 以(销售, async () => (await 读财务挂载({ me: 销售 as never, 规则: await 生效组织规则() as never, org: null as never, p: await prisma.project.findUniqueOrThrow({ where: { id: 项目id } }) as never })).财务板块);

describe("丢单且有到账，财务核留下多少（T-1396）", () => {
  it("没有到账：不进待办、不用核；有一笔到账的才进", async () => {
    await 丢();
    expect(await 待办()).toEqual([]);
    expect((await 卡())?.取消 ?? null).toBeNull();
    expect(await 核(0)).toEqual({ ok: false, error: 取消话.不用确认 });
    await 备款();
    expect(await 待办()).toEqual([项目id]);
  });
  it("到账已确认、没核：退款先请财务核，财务有待办", async () => {
    const p = await 备款();
    await 丢();
    expect(await 退款(p, 3000)).toEqual({ ok: false, error: 登记话.先核 });
    expect(await 待办()).toEqual([项目id]);
    expect((await 卡())!.取消).toMatchObject({ 丢单: true, 已核: false, 能确认: true });
    const 信 = await prisma.entNotice.findMany({ where: { userId: 财务.id, dedupeKey: { startsWith: `cancel-todo:${项目id}:` } }, select: { title: true } });
    expect(信.map((x) => x.title)).toEqual([expect.stringContaining("丢单了，收过的钱等财务核")]);
  });
  it("核留下 0：应收 0，能退 3,000，再退 0.01 被拒", async () => {
    const p = await 备款();
    await 丢();
    expect(await 核(0)).toEqual({ ok: true });
    expect(await 应收()).toBe(0);
    expect(await 待办()).toEqual([]);
    expect(await 退款(p, 3000)).toEqual({ ok: true });
    expect(await 退款(p, 0.01)).toMatchObject({ ok: false });
  });
  it("核留下 1,000：退 2,001 被拒，能退 2,000", async () => {
    const p = await 备款();
    await 丢();
    expect(await 核(1000)).toEqual({ ok: true });
    expect(await 退款(p, 2001)).toMatchObject({ ok: false });
    expect(await 退款(p, 2000)).toEqual({ ok: true });
  });
  it("到账没确认：不给核、不给退，确认后再核", async () => {
    const p = await 记到账();
    await 丢();
    expect(await 退款(p, 3000)).toEqual({ ok: false, error: 退款话.到账没确认 });
    expect(await 核(0)).toEqual({ ok: false, error: 取消话.到账没确认 });
    await 认(p);
    expect(await 核(0)).toEqual({ ok: true });
  });
  it("改回进程：先提示清金额，应收回到 10,000，待确认退款单按新数重算", async () => {
    const p = await 备款();
    await 丢();
    expect(await 核(1000)).toEqual({ ok: true });
    expect(await 退款(p, 2000)).toEqual({ ok: true });
    const 单 = await prisma.entRefund.findFirstOrThrow({ where: { projectId: 项目id } });
    expect(await 以(销售, () => 看板推进预检(项目id, { ...原位, result: null }))).toMatchObject({ ok: true, 清取消金额: true });
    expect(await 以(销售, () => 改项目节点(项目id, { ...原位, result: null }))).toMatchObject({ ok: true });
    expect(await prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } })).toMatchObject({ cancelStatus: null, cancelKeepAmount: null });
    expect(await 应收()).toBe(1000000);
    expect(await 以(财务, () => 动.确认退款(单.id))).toMatchObject({ ok: false });
  });
  it("启用前丢的不进待办，打开那一单仍能核", async () => {
    await 备款();
    await 丢();
    const { at } = await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: 项目id, toResult: "丢单" } }); // 进度记录的时刻由库写，不跟注入的钟
    await setSetting(启用时间键, new Date(at.getTime() + 天).toISOString());
    invalidateSettingsCache();
    expect(await 待办()).toEqual([]);
    expect((await 卡())!.取消).toMatchObject({ 丢单: true, 能确认: true });
    expect(await 核(0)).toEqual({ ok: true });
  });
  it("终止确认框：有到账才带「由财务核」的标记", async () => {
    expect((await 框())?.丢单要核).toBeUndefined();
    await 记到账();
    expect((await 框())?.丢单要核).toBe(true);
  });
  it("财务板块关着：应收不变、不给核、没有标记", async () => {
    await 备款();
    await 开(false);
    expect((await 框())?.丢单要核).toBeUndefined();
    await 丢();
    expect(await 核(0)).toEqual({ ok: false, error: 退款话.关着 });
    expect(await prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } })).toBeNull();
  });
});

describe("退款卡上的发票张数和通知同一份判定（T-1526）", () => {
  const 开票 = (amount: number, voided = false) => prisma.entProjectInvoice.create({ data: { projectId: 项目id, currency: "CNY", amount, voidedAt: voided ? new Date(T0) : null } });
  const 张 = async () => (await 卡())!.取消!.票?.张;
  it("没核不出；超过留下的才出，作废的不数；全作废了不出", async () => {
    await 备款(); await 丢();
    await 开票(800); await 开票(700); await 开票(9000, true);
    expect(await 张()).toBeUndefined();
    expect(await 核(2000)).toMatchObject({ ok: true });
    expect(await 张()).toBeUndefined();
    expect(await 核改(1000)).toMatchObject({ ok: true });
    expect(await 张()).toBe(2);
    await prisma.entProjectInvoice.updateMany({ where: { projectId: 项目id }, data: { voidedAt: new Date(T0) } });
    expect(await 张()).toBeUndefined();
  });
});
const 核改 = (keep: number) => 以(财务, () => 动.改留下金额Action(项目id, { keep, 看到留下: 2000 }));
