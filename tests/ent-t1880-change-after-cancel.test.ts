/** 订单取消后，财务同意过的改合同不能再传签好件生效（T-1880）。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 发起变更, 审变更, 传签好件, 丢单话 } from "@/packs/finance/lib/board/contract-change-db";
import { 改项目节点 } from "@/app/(app)/projects/actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 项目id = "", 合同id = "";
const 造人 = async (key: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 件 = () => ({ name: "签好件.pdf", mime: "application/pdf", 字节: new Uint8Array([37, 80, 68, 70, 45, 49]) });
const 同意过的变更 = async (): Promise<string> => {
  const r = await 以(销售, () => 发起变更(销售, 项目id, { kind: "改金额", contractId: 合同id, amount: 120, currency: "CNY", reason: "客户加量" })) as { id: string };
  expect(await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" }))).toMatchObject({ ok: true });
  return r.id;
};
const 传 = (id: string, 谁: 人 = 销售) => 以(谁, () => 传签好件(谁, id, { amount: 120, currency: "CNY", 文件: 件() }));
const 取消订单 = (categoryId: string) => 以(销售, () => 改项目节点(项目id, { phase: "订单", node: "生产备货", result: "异常状态" }, { categoryId, 备注: "客户取消" }));
const 没动 = async () => {
  expect((await prisma.entContractChange.findMany()).map((c) => c.status)).toEqual(["已同意"]);
  expect((await prisma.entProjectContract.findMany()).map((c) => [c.amount, c.status])).toEqual([[100, "生效"]]);
  expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).contractAmount).toBe(100);
  expect(await prisma.attachment.count()).toBe(0);
};
const 取消话 = "订单已取消，这份改合同不再生效";

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "sales"); 财务 = await 造人("fin", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", contractAmount: 100, contractCurrency: "CNY" } })).id;
  合同id = (await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" } })).id;
  for (const id of ["dispute-cancel", "void"]) await prisma.projectExceptionCategory.upsert({ where: { id }, update: {}, create: { id, name: `编造${id}` } });
  忘掉企业版范围();
  await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", true); await 写能力开关(能力表.多合同, true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("财务同意过的改合同遇到订单取消", () => {
  it.each(["dispute-cancel", "void"])("取消（%s）后负责人和财务都传不上，合同金额不变", async (类) => {
    const id = await 同意过的变更();
    expect(await 取消订单(类)).toMatchObject({ ok: true });
    expect(await 传(id)).toEqual({ ok: false, error: 取消话 });
    expect(await 传(id, 财务)).toEqual({ ok: false, error: 取消话 });
    await 没动();
  });
  it("没取消：照旧生效", async () => {
    const id = await 同意过的变更();
    expect(await 传(id)).toMatchObject({ ok: true, status: "已生效" });
    expect((await prisma.entProjectContract.findUniqueOrThrow({ where: { id: 合同id } })).amount).toBe(120);
  });
  it("丢单：还是原来那句", async () => {
    const id = await 同意过的变更();
    await prisma.project.update({ where: { id: 项目id }, data: { result: "丢单" } });
    expect(await 传(id)).toEqual({ ok: false, error: 丢单话 });
    await 没动();
  });
  it("取消撤回、订单又走起来：能接着传", async () => {
    const id = await 同意过的变更();
    expect(await 取消订单("dispute-cancel")).toMatchObject({ ok: true });
    expect(await 以(销售, () => 改项目节点(项目id, { phase: "订单", node: "生产备货" }))).toMatchObject({ ok: true });
    expect(await 传(id)).toMatchObject({ ok: true, status: "已生效" });
    expect((await prisma.entProjectContract.findUniqueOrThrow({ where: { id: 合同id } })).amount).toBe(120);
  });
});
