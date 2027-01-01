/** 丢单 / 取消时等审的合同变更撤回（T-1395）。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读组织 } from "@/lib/enterprise/org";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 发起变更, 审变更, 丢单话 } from "@/packs/finance/lib/board/contract-change-db";
import { 读合同变更卡 } from "@/packs/finance/lib/board/contract-change-read";
import { 读财务待办 } from "@/packs/finance/lib/board/board-todo";
import { 改项目节点 } from "@/app/(app)/projects/actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 项目id = "", 合同id = "";
const 造人 = async (key: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 发起 = () => 以(销售, () => 发起变更(销售, 项目id, { kind: "改金额", contractId: 合同id, amount: 120, currency: "CNY", reason: "客户加量" }));
const 变更 = () => prisma.entContractChange.findMany({ orderBy: { createdAt: "asc" } });
const 通知 = async () => (await prisma.entNotice.findMany({ where: { kind: "合同变更", title: { contains: "自动撤回" } } })).map((n) => n.userId).sort();
const 丢单 = () => 以(销售, () => 改项目节点(项目id, { phase: "商机", node: "首款到账", result: "丢单" }, { 备注: "客户不做了", 无效原因: "联系方式无效" }));
const 进订单 = () => prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
const 取消订单 = () => 以(销售, () => 改项目节点(项目id, { phase: "订单", node: "生产备货", result: "异常状态" }, { categoryId: "dispute-cancel", 备注: "客户取消" }));

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "sales"); 财务 = await 造人("fin", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "首款到账", contractAmount: 100, contractCurrency: "CNY" } })).id;
  合同id = (await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" } })).id;
  忘掉企业版范围();
  await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", true); await 写能力开关(能力表.多合同, true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("等审的合同变更遇到丢单 / 取消", () => {
  it("销售点丢单：变更撤回、待办没了、发起人和财务各一条通知", async () => {
    expect(await 发起()).toMatchObject({ ok: true });
    expect(await 丢单()).toMatchObject({ ok: true });
    expect((await 变更())[0]).toMatchObject({ status: "已撤回", withdrawnById: 销售.id });
    expect((await 以(财务, () => 读财务待办(财务)))!.合同).toEqual([]);
    expect(await 通知()).toEqual([销售.id, 财务.id].sort());
  });
  it("已卡住的旧单：财务同意不了，能「不同意」，待办行标着丢单", async () => {
    const r = await 发起() as { id: string };
    await prisma.project.update({ where: { id: 项目id }, data: { result: "丢单" } }); // 修之前落的丢单：变更还挂着
    expect((await 以(财务, () => 读财务待办(财务)))!.合同).toMatchObject([{ id: r.id, 只能拒: "项目已丢单，只能不同意" }]);
    expect(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" }))).toEqual({ ok: false, error: 丢单话 });
    expect(await 以(财务, () => 审变更(财务, r.id, { 同意: false, 原因: "单子丢了", 看到的: "待审" }))).toMatchObject({ ok: true });
    expect((await 变更())[0].status).toBe("已拒绝");
  });
  it.each(["待审", "待重审"])("取消前就卡住的旧单（%s）：同意不了、卡上没有同意，「不同意」能结掉", async (status) => {
    await 进订单();
    await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "编造取消类" } });
    const r = await 发起() as { id: string };
    await prisma.entContractChange.update({ where: { id: r.id }, data: { status } });
    await prisma.project.update({ where: { id: 项目id }, data: { result: "异常状态", exceptionCategoryId: "dispute-cancel" } });
    const 话 = "订单已取消，不能同意，点不同意结掉";
    const 卡 = (await 以(财务, async () => 读合同变更卡({ me: 财务, org: await 读组织(), p: { id: 项目id } } as never)))!.变更们[0];
    expect(卡).toMatchObject({ 能审: true, 停: 话 });
    expect((await 以(财务, () => 读财务待办(财务)))!.合同).toMatchObject([{ id: r.id, 只能拒: "订单已取消，只能不同意" }]);
    const 看到的 = status as "待审";
    expect(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的, 看到的钱: { 金额: 120, 币种: "CNY" } }))).toEqual({ ok: false, error: 话 });
    expect(await 以(财务, () => 审变更(财务, r.id, { 同意: false, 原因: "订单取消了", 看到的 }))).toMatchObject({ ok: true });
    expect((await 变更())[0].status).toBe("已拒绝");
  });
  it("取消订单：同样撤回并通知两边", async () => {
    await 进订单();
    await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "编造取消类" } });
    expect(await 发起()).toMatchObject({ ok: true });
    expect(await 取消订单()).toMatchObject({ ok: true });
    expect((await 变更())[0].status).toBe("已撤回");
    expect(await 通知()).toEqual([销售.id, 财务.id].sort());
  });
  it("财务同意后取消订单：卡上不再等传签好件、不给上传", async () => {
    await 进订单();
    await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "编造取消类" } });
    const r = await 发起() as { id: string };
    expect(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" }))).toMatchObject({ ok: true });
    const 卡 = async () => (await 以(销售, async () => 读合同变更卡({ me: 销售, org: await 读组织(), p: { id: 项目id } } as never)))!.变更们[0];
    expect(await 卡()).toMatchObject({ status: "已同意", 能传: true });
    expect(await 取消订单()).toMatchObject({ ok: true });
    const 后 = await 卡();
    expect(后).toMatchObject({ status: "已同意", 停: "订单已取消，这份改合同不再生效", 作废了: true, 能传: false });
  });
  it("丢单后改回：那张变更不恢复，能重新发起", async () => {
    await 发起();
    expect(await 丢单()).toMatchObject({ ok: true });
    expect(await 以(销售, () => 改项目节点(项目id, { phase: "商机", node: "首款到账" }))).toMatchObject({ ok: true });
    expect((await 变更())[0].status).toBe("已撤回");
    expect(await 发起()).toMatchObject({ ok: true });
    expect((await 变更()).map((c) => c.status).sort()).toEqual(["已撤回", "待审"].sort());
  });
  it("没有等审变更：丢单不动历史变更、不发撤回通知", async () => {
    const r = await 发起() as { id: string };
    await 以(财务, () => 审变更(财务, r.id, { 同意: false, 原因: "不做", 看到的: "待审" }));
    expect(await 丢单()).toMatchObject({ ok: true });
    expect((await 变更())[0].status).toBe("已拒绝");
    expect(await 通知()).toEqual([]);
    expect(await prisma.auditLog.count({ where: { action: "contract-change-withdraw" } })).toBe(0);
  });
});
