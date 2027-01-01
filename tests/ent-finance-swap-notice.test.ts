/** 财务换人后补发没办完的到账提醒（T-1741）。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, requireAdmin: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 到账待办, 平台到账待办, 平台批对一下 } from "@/packs/finance/lib/board/todo-notice";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 设指定人 } from "@/app/(app)/settings/org-actions";
import { deactivateUser, saveUser } from "@/app/(app)/settings/actions";
import { reactivateUser } from "@/app/(app)/settings/member-status-actions";
import { 删回款 } from "@/packs/finance/lib/payment-db";
import { 撤销回款确认 } from "@/packs/finance/lib/proof-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 甲: 人, 乙: 人, 销售: 人, 项目id = "";
const 现在 = new Date(1_700_020_000_000);
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关(能力表.多合同, true); await 写能力开关("invoice-by-amount", true); await 写能力开关("finance-proof", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
const 以管 = <T,>(fn: () => Promise<T>) => { mocks.user = { ...管 }; return 以谁的身份(管.id, fn); };
const 名单 = async (...人们: 人[]) => { expect(await 以管(() => 设指定人("财务", 人们.map((u) => u.id)))).toMatchObject({ ok: true }); };
const 记款 = async (确认 = false) => {
  const p = await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: 现在, currency: "CNY", amount: 10, userId: 销售.id, confirmedAt: 确认 ? 现在 : null } });
  await 到账待办(销售.id, p.id);
  return p.id;
};
const 到账键 = [{ dedupeKey: { startsWith: "pay-" } }, { dedupeKey: { startsWith: "plat-pay:" } }];
const 行 = async (u: 人) => prisma.entNotice.findMany({ where: { userId: u.id, OR: 到账键 } });
const 未读 = async (u: 人) => (await 行(u)).filter((r) => !r.readAt).map((r) => r.dedupeKey).sort();

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(现在);
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("boss", "ADMIN", "director"); 甲 = await 造人("fa", "SALES", "admin"); 乙 = await 造人("fb", "SALES", "admin"); 销售 = await 造人("s1", "SALES", "sales");
  开票列表财务.add(甲.id); 开票列表财务.add(乙.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [甲.id, 乙.id]);
  await setSetting(指定人键, { 财务: [甲.id] });
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货" } })).id;
  忘掉企业版范围();
  await 开(true);
  await 记启用时间();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(甲.id); 开票列表财务.delete(乙.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("财务换人补到账提醒", () => {
  it("甲换成乙：两笔没确认的乙收到，甲那两条标已读；确认过的不补；再换回甲看得到、不重复", async () => {
    const 键 = [`pay-confirm:${await 记款()}`, `pay-confirm:${await 记款()}`].sort();
    await 记款(true);
    expect(await 未读(甲)).toEqual(键);
    await 名单(乙);
    expect(await 未读(乙)).toEqual(键);
    expect(await 行(乙)).toHaveLength(2);
    expect(await 未读(甲)).toEqual([]);
    await 名单(甲);
    expect(await 未读(甲)).toEqual(键);
    expect(await 行(甲)).toHaveLength(2);
    expect(await 未读(乙)).toEqual([]);
  });
  it("新加的人打不开这个项目：不补给他", async () => {
    const 外 = await 造人("fc", "SALES", "sales");
    开票列表财务.add(外.id);
    await setSetting(可标已开票键, [甲.id, 乙.id, 外.id]);
    忘掉企业版范围();
    const id = await 记款();
    await 名单(甲, 乙, 外);
    expect(await 未读(乙)).toEqual([`pay-confirm:${id}`]);
    expect(await 行(外)).toEqual([]);
    开票列表财务.delete(外.id);
  });
  it("多加一位、甲还在：甲的不动，新加的收到没办完的；平台批款也补", async () => {
    const id = await 记款();
    const 批 = await prisma.entPlatformSettle.create({ data: { platform: "编造平台", currency: "CNY", createdById: 销售.id } });
    const 款 = await prisma.entPlatformReceipt.create({ data: { settleId: 批.id, amount: 10, currency: "CNY", paidAt: 现在, createdById: 销售.id } });
    await prisma.entNotice.updateMany({ where: { userId: 甲.id }, data: { readAt: 现在 } });
    await 名单(甲, 乙);
    expect(await 未读(乙)).toEqual([`pay-confirm:${id}`, `plat-pay:${款.id}`].sort());
    expect(await 未读(甲)).toEqual([]);
    expect(await 行(甲)).toHaveLength(1);
  });
  it("超过 20 笔合成一条；换回再换过去不重复；全确认后标已读", async () => {
    const ids: string[] = [];
    for (let i = 0; i < 21; i++) ids.push(await 记款());
    await 名单(乙);
    expect((await 行(乙)).map((r) => [r.title, r.link, r.readAt])).toEqual([["有多笔到账待确认", `/invoicing?tab=${encodeURIComponent("待办")}`, null]]);
    expect(await 未读(甲)).toEqual([]);
    await 名单(甲); await 名单(乙);
    expect(await 行(乙)).toHaveLength(1);
    expect((await 未读(乙))).toHaveLength(1);
    await prisma.entProjectPayment.updateMany({ data: { confirmedAt: 现在 } });
    await 到账待办(乙.id, ids[0]);
    expect(await 未读(乙)).toEqual([]);
  });
  it("只剩启用前的旧回款没确认：合并那条也标已读", async () => {
    await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: 现在, currency: "CNY", amount: 10, userId: 销售.id, createdAt: new Date(现在.getTime() - 86_400_000) } });
    const ids: string[] = [];
    for (let i = 0; i < 21; i++) ids.push(await 记款());
    await 名单(乙);
    expect(await 未读(乙)).toEqual(["pay-backlog:"]);
    await prisma.entProjectPayment.updateMany({ where: { id: { in: ids } }, data: { confirmedAt: 现在 } });
    await 到账待办(乙.id, ids[0]);
    expect(await 未读(乙)).toEqual([]);
  });
  it("合并那条里的平台批款整批作废后：没有别的待确认就标已读", async () => {
    const 批 = await prisma.entPlatformSettle.create({ data: { platform: "编造平台", currency: "CNY", createdById: 销售.id } });
    for (let i = 0; i < 21; i++) await prisma.entPlatformReceipt.create({ data: { settleId: 批.id, amount: 10, currency: "CNY", paidAt: 现在, createdById: 销售.id } });
    await 名单(乙);
    expect(await 未读(乙)).toEqual(["pay-backlog:"]);
    await prisma.entPlatformSettle.updateMany({ data: { status: "已作废", voidedAt: 现在 } });
    await 平台批对一下(批.id);
    expect(await 未读(乙)).toEqual([]);
  });
  it("财务板块没开：什么都不做", async () => {
    await 记款();
    await 开(false);
    const 前 = await prisma.entNotice.findMany({ orderBy: { id: "asc" } });
    await 以管(() => 设指定人("财务", [乙.id]));
    await 以管(() => deactivateUser(甲.id, 乙.id));
    expect(await prisma.entNotice.findMany({ where: { OR: 到账键 }, orderBy: { id: "asc" } })).toEqual(前);
  });
  it("停用甲，名单里的乙接着办：收到没办完的，甲的标已读", async () => {
    await setSetting(指定人键, { 财务: [甲.id, 乙.id] });
    忘掉企业版范围();
    const p = await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: 现在, currency: "CNY", amount: 10, userId: 销售.id } });
    await 到账待办(乙.id, p.id); // 乙自己记的，当时只发给了甲
    expect(await 未读(乙)).toEqual([]);
    expect(await 以管(() => deactivateUser(甲.id, 乙.id))).toMatchObject({ ok: true });
    expect(await 未读(乙)).toEqual([`pay-confirm:${p.id}`]);
    expect(await 未读(甲)).toEqual([]);
  });
  const 停用 = async (u: 人, 接: 人) => { expect(await 以管(() => deactivateUser(u.id, 接.id))).toMatchObject({ ok: true }); };
  const 启用 = async (u: 人) => { expect(await 以管(() => saveUser({ id: u.id, name: u.name, email: u.email, title: u.title, role: u.role, active: true }))).toMatchObject({ ok: true }); };
  const 记多笔 = async (n: number) => { const ids: string[] = []; for (let i = 0; i < n; i++) ids.push(await 记款()); return ids; };
  const 确认 = async (ids: string[]) => { await prisma.entProjectPayment.updateMany({ where: { id: { in: ids } }, data: { confirmedAt: 现在 } }); await 到账待办(管.id, ids[0]); };
  const 点恢复 = async (u: 人) => { expect(await 以管(() => reactivateUser(u.id))).toMatchObject({ ok: true }); };
  it.each([["编辑资料里改成在职", 启用], ["成员抽屉底部点「恢复」", 点恢复]])("停用甲再启用甲（%s）：没确认的回款和平台批款回到未读，不多出一条", async (_名, 回来) => {
    const id = await 记款();
    const 批 = await prisma.entPlatformSettle.create({ data: { platform: "编造平台", currency: "CNY", createdById: 销售.id } });
    const 款 = await prisma.entPlatformReceipt.create({ data: { settleId: 批.id, amount: 10, currency: "CNY", paidAt: 现在, createdById: 销售.id } });
    await 平台到账待办(销售.id, 款.id);
    const 键 = [`pay-confirm:${id}`, `plat-pay:${款.id}`].sort();
    expect(await 未读(甲)).toEqual(键);
    await 停用(甲, 乙);
    expect(await 未读(甲)).toEqual([]);
    await 回来(甲);
    expect(await 未读(甲)).toEqual(键);
    expect(await 行(甲)).toHaveLength(2);
  });
  it.each([["编辑资料里改成在职", 启用], ["成员抽屉底部点「恢复」", 点恢复]])("停用再启用一位不是财务的人（%s）：什么都不发", async (_名, 回来) => {
    await 记款();
    await 停用(乙, 甲);
    const 前 = await prisma.entNotice.findMany({ where: { OR: 到账键 }, orderBy: { id: "asc" } });
    await 回来(乙);
    expect(await prisma.entNotice.findMany({ where: { OR: 到账键 }, orderBy: { id: "asc" } })).toEqual(前);
  });
  it("乙手上有未读合并条，另一位财务停用：只有那一条，不逐条新建", async () => {
    const ids = await 记多笔(21);
    await 名单(甲, 乙);
    await 确认(ids.slice(0, 10));
    expect(await 未读(乙)).toEqual(["pay-backlog:"]);
    await 停用(甲, 乙);
    expect(await 未读(乙)).toEqual(["pay-backlog:"]);
    expect(await 行(乙)).toHaveLength(1);
  });
  it("最后一笔没确认的回款被删：合并条标已读", async () => {
    const ids = await 记多笔(21);
    await 名单(乙);
    await 确认(ids.slice(1));
    expect(await 未读(乙)).toEqual(["pay-backlog:"]);
    mocks.user = { ...销售 };
    expect(await 以谁的身份(销售.id, () => 删回款(销售, ids[0]))).toMatchObject({ ok: true });
    expect(await 未读(乙)).toEqual([]);
  });
  it("只收过合并条的人，最后一笔确认后又撤回：合并条回到未读；走掉的人不恢复", async () => {
    const ids = await 记多笔(21);
    await 名单(乙);
    await 确认(ids);
    expect(await 未读(乙)).toEqual([]);
    expect(await 以管(() => 撤销回款确认(管, ids[0], "编造原因", 现在))).toMatchObject({ ok: true });
    expect(await 未读(乙)).toEqual(["pay-backlog:"]);
    expect((await 行(甲)).filter((r) => r.dedupeKey === "pay-backlog:" && !r.readAt)).toEqual([]);
  });
});
