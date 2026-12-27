/** 合同识别保存（T-1131）：没确认的金额直接调服务端也写不进；日志记认出的值和存下的值；入口只给该给的人。数据全是编的 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 合同卡数据of } from "@/lib/project/contract-card-db";
import { 建合同Action } from "@/app/(app)/projects/[id]/contract-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 财务: 人, 市管: 人;
let 项目id = "";
const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (财务管理: boolean, 多合同: boolean) => { await 写能力开关("finance-mgmt", 财务管理); await 写能力开关("multi-contract", 多合同); };
const 项目行 = async () => (await prisma.project.findUnique({ where: { id: 项目id }, include: { members: { where: { inviteStatus: "JOINED" }, select: { userId: true } } } }))!;
const 卡 = async (u: 人) => { const p = await 项目行(); return 以(u, async () => 合同卡数据of(u, await 权限组织(), { ...p, 已加入: p.members.map((m) => m.userId) })); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  市管 = await 造人("mk", "测试市管", "SALES", "marketing_mgr");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  const p = await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "需求确认", amount: 100000, currency: "CNY" } });
  项目id = p.id;
  await 写能力开关("finance-mgmt", true); await 写能力开关("multi-contract", true); await 写能力开关("finance-board", true); await 写能力开关("contract-ocr", true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

const 记录 = { 合同号: "编号-甲", 币种: "CNY", 总金额: [1000, 2000] };
const 认过币 = { 值: "CNY", 已确认: true };
const 交 = (amount: unknown, currency: unknown = 认过币) => 以(销售, () => 建合同Action(项目id, { kind: "主合同", amount: amount as number, currency: currency as string }, 记录));

it("没确认的金额直接调服务端写不进；确认过的写进并记 认出 → 存下", async () => {
  for (const a of [1000, { 值: 1000 }, { 值: 1000, 已确认: "是" }, { 值: 0, 已确认: true }, undefined]) expect(await 交(a)).toMatchObject({ ok: false, error: expect.stringContaining("还没确认") });
  expect(await 以(销售, () => 建合同Action(项目id, { kind: "主合同", amount: { 值: 9 } as never, currency: "CNY" }))).toMatchObject({ ok: false });
  for (const c of ["CNY", null, { 值: "CNY" }, { 值: "CNY", 已确认: "是" }]) expect(await 交({ 值: 2000, 已确认: true }, c)).toMatchObject({ ok: false, error: expect.stringContaining("币种还没确认") });
  expect(await prisma.entProjectContract.count()).toBe(0);
  expect(await 交({ 值: 2000, 已确认: true })).toMatchObject({ ok: true });
  expect((await prisma.entProjectContract.findFirst())?.amount).toBe(2000);
  const 志 = await prisma.auditLog.findFirst({ where: { action: "contract-ocr-save" } });
  expect(志?.userId).toBe(销售.id);
  expect(JSON.parse(志!.detail!)).toMatchObject({ 认出: { 总金额: [1000, 2000] }, 存下: { amount: 2000 } });
});

it("入口：能录合同的人有；只读的人、外贸项目、开关关着没有", async () => {
  expect((await 卡(销售))?.识别).toEqual({ 已有阶段: false });
  expect((await 卡(别的销售))?.识别).toBeUndefined();
  await prisma.project.update({ where: { id: 项目id }, data: { bizLine: "外贸" } });
  expect((await 卡(销售))?.识别).toBeUndefined();
  await prisma.project.update({ where: { id: 项目id }, data: { bizLine: "内贸" } });
  await 写能力开关("contract-ocr", false); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
  expect((await 卡(销售))?.识别).toBeUndefined();
});
