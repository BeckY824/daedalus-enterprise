/**
 * T-1918：没装财务时项目页也有合同卡（合同卡是底座的）；装了财务的照旧随「财务管理」。
 * 测试数据都是编的；不依赖今天的日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/biz-core/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/biz-core/permissions";
import { 多合同开着 } from "@/lib/project-core/contracts-switch";
import { 建合同, 改合同 } from "@/lib/project/contracts-db";
import { 合同卡数据of } from "@/lib/project/contract-card-db";
import { 父开关of, 按装机说, 开关of, 开关后果of } from "@/lib/enterprise/switch-table";
import { 值话of } from "@/lib/enterprise/switch-overview";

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
  const p = await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY" } });
  项目id = p.id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

const 装机 = (没装: string) => { vi.stubEnv("CRM_PACKS_OFF", 没装); };

describe("没装财务", () => {
  it("多合同开着：销售开自己的项目有合同卡，能新增、能改、再取还在；不写财务的表、卡里不提结算", async () => {
    装机("财务");
    await 开(false, true);
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "已确认" } });
    expect(多合同开着()).toBe(true);
    const 初 = await 卡(销售);
    expect(初?.能写).toBe(true);
    expect(初?.结算已确认).toBe(false);
    expect(初?.变更).toBeUndefined();
    expect(初?.识别).toBeUndefined();
    const r = await 以(销售, () => 建合同(销售, 项目id, { kind: "主合同", amount: 5000, currency: "CNY" }));
    expect(r.ok).toBe(true);
    const id = r.ok ? r.id : "";
    expect((await 以(销售, () => 改合同(销售, id, { kind: "主合同", amount: 6000, currency: "CNY" }))).ok).toBe(true);
    expect((await 卡(销售))?.合同们.map((c) => c.amount)).toEqual([6000]);
    expect([await prisma.entPaymentStage.count(), await prisma.entContractChange.count(), await prisma.entCommission.count()]).toEqual([0, 0, 0]);
  });

  it("多合同关着：没有合同卡，合同金额仍是项目上那一格", async () => {
    装机("财务");
    await 开(true, false);
    expect(多合同开着()).toBe(false);
    expect(await 卡(销售)).toBeNull();
  });

  it("没有看合同权限的人看不到合同卡", async () => {
    装机("财务");
    await 开(false, true);
    expect(await 卡(市管)).toBeNull();
  });
});

describe("装了财务：和改前一样", () => {
  it.each([["", false, false], ["", true, true]])("没装=%j 财务管理=%s → 开着=%s", async (没装, 财务管理, 应) => {
    装机(没装);
    await 开(财务管理, true);
    expect(多合同开着()).toBe(应);
    expect(!!(await 卡(销售))).toBe(应);
  });

  it("停付财务：照旧随财务管理", async () => {
    vi.stubEnv("CRM_PACKS_PAUSED", "财务");
    await 开(false, true);
    expect(多合同开着()).toBe(false);
    await 开(true, true);
    expect(多合同开着()).toBe(true);
  });
});

describe("设置页：没装财务时「多合同」自己能拨", () => {
  const 入 = { 值: { multi_contract: true, finance_mgmt: false }, 持有上限: 0, 节点范围: "全部", 三态: {}, 字段权限表改过: false } as unknown as Parameters<typeof 值话of>[2];
  it("没装财务：不挂在财务管理下，全览写「开」，说明和后果不提财务管理", () => {
    装机("财务");
    expect(父开关of("multi_contract")).toBeUndefined();
    expect(值话of("multi_contract", true, 入)).toBe("开");
    expect(按装机说("multi_contract", 开关of.multi_contract.what)).not.toContain("财务管理");
    expect(JSON.stringify(开关后果of("multi_contract", true).后果)).not.toContain("财务管理");
  });
  it("装了财务：照旧挂在财务管理下，字一个不变", () => {
    装机("");
    expect(父开关of("multi_contract")).toBe("finance_mgmt");
    expect(值话of("multi_contract", true, 入)).toBe("开 · 不起作用");
    expect(按装机说("multi_contract", 开关of.multi_contract.what)).toBe(开关of.multi_contract.what);
    expect(父开关of("payment_fx")).toBe("finance_mgmt");
  });
});
