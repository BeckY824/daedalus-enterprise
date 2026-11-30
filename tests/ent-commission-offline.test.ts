/**
 * 项目「提成已线下结清」标记（E-564 第 1 条做法 A，迁移 196，lib/project/commission-offline.ts）：
 *   标了之后再填底价不生成（固定）提成、底价照存；没标的照常；撤销后再填照常；只有系统管理员能标 / 撤销，别人调接口被拒；
 *   已固定的不能标；标 / 撤各一条操作日志；提成卡不算预估 / 实际；合并项目标记跟着走、撤回合并时清回。测试数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读组织 } from "@/lib/enterprise/org";
import { 存项目底价, 读项目提成 } from "@/lib/project/commission-db";
import { 改节点 } from "@/lib/project/db";
import { 标项目提成已线下结清 } from "@/app/(app)/projects/actions";
import { 线下结清文案, 只有系统管理员能标话 } from "@/lib/project/commission-offline";
import { 执行项目合并, 撤回项目合并 } from "@/lib/enterprise/project-merge";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 乙: 人, 丙: 人, 经理: 人;

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
let 客户id = "", 订单id = "";
const 新订单 = async () => (await prisma.project.create({ data: { name: "编造订单", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node: "生产备货", amount: 120000 } })).id;
const 提成 = (id: string) => prisma.entCommission.findUnique({ where: { projectId: id } });
const 标记 = (id: string) => prisma.project.findUniqueOrThrow({ where: { id }, select: { commissionOfflineSettledAt: true, commissionOfflineSettledById: true } });
const 卡 = async (who: 人, id: string) => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id } });
  return 读项目提成(who, p, [], await 读组织(), () => "某人", prisma);
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  乙 = await 造人("s1", "测试销售甲", "SALES", "sales");
  丙 = await 造人("s2", "测试销售乙", "SALES", "sales");
  经理 = await 造人("mg", "测试销售管理", "SALES", "sales_mgr");
  await setSetting("business", { projectMode: true });
  客户id = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000002", salesOwnerId: 乙.id } })).id;
  订单id = await 新订单();
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("标了不固定提成", () => {
  it("没标的：订单阶段填底价当场固定", async () => {
    expect(await 以(乙, () => 存项目底价(乙, 订单id, 100000))).toMatchObject({ ok: true, 固定了: true });
    expect(await 提成(订单id)).toMatchObject({ basePrice: 100000, fixedTotal: 8000 });
  });

  it("标了：填底价照存，但不固定、没有实际提成；卡上不算预估 / 实际", async () => {
    expect(await 以(管, () => 标项目提成已线下结清(订单id, true))).toEqual({ ok: true, 变了: true, customerId: 客户id });
    expect(await 以(乙, () => 存项目底价(乙, 订单id, 100000))).toMatchObject({ ok: true, 变了: true, 固定了: false });
    expect(await 提成(订单id)).toMatchObject({ basePrice: 100000, fixedAt: null, fixedTotal: null });
    const c = await 以(乙, () => 卡(乙, 订单id));
    expect(c).toMatchObject({ 项目底价: 100000, 预估: null, 实际: null, 每人: [], 线下结清: { 时刻: expect.any(String) }, 能标线下结清: false });
    expect(线下结清文案).toContain("线下结清");
  });

  it("标了：项目从商机赢单进订单也不固定（节点变更路径）", async () => {
    const id = (await prisma.project.create({ data: { name: "编造商机", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, phase: "商机", node: "首款支付", amount: 120000 } })).id;
    await prisma.entCommission.create({ data: { projectId: id, basePrice: 100000, updatedById: 乙.id } });
    await 以(管, () => 标项目提成已线下结清(id, true));
    expect(await 以(乙, () => 改节点(乙, id, { phase: "订单", node: "生产备货" }))).toMatchObject({ ok: true });
    expect(await 提成(id)).toMatchObject({ basePrice: 100000, fixedAt: null });
  });

  it("撤销后再填底价照常固定；标记两列清空", async () => {
    await 以(管, () => 标项目提成已线下结清(订单id, true));
    expect((await 标记(订单id)).commissionOfflineSettledById).toBe(管.id);
    expect(await 以(管, () => 标项目提成已线下结清(订单id, false))).toMatchObject({ ok: true, 变了: true });
    expect(await 标记(订单id)).toEqual({ commissionOfflineSettledAt: null, commissionOfflineSettledById: null });
    expect(await 以(乙, () => 存项目底价(乙, 订单id, 100000))).toMatchObject({ ok: true, 固定了: true });
    expect(await 提成(订单id)).toMatchObject({ fixedTotal: 8000 });
  });

  it("订单阶段、底价已填、标了：撤销时当场补固定，日志记补固定", async () => {
    await 以(管, () => 标项目提成已线下结清(订单id, true));
    await 以(乙, () => 存项目底价(乙, 订单id, 100000));
    expect(await 提成(订单id)).toMatchObject({ fixedAt: null });
    expect(await 以(管, () => 标项目提成已线下结清(订单id, false))).toMatchObject({ ok: true, 变了: true });
    expect(await 提成(订单id)).toMatchObject({ fixedAt: expect.any(Date), fixedTotal: 8000 });
    const 撤 = await prisma.auditLog.findFirst({ where: { entityId: 订单id, action: "commission-offline-undo" } });
    expect(JSON.parse(撤!.detail ?? "{}")).toMatchObject({ 补固定: true });
  });

  it("标 / 撤各一条操作日志；重复标不变、不重记", async () => {
    await 以(管, () => 标项目提成已线下结清(订单id, true));
    expect(await 以(管, () => 标项目提成已线下结清(订单id, true))).toMatchObject({ ok: true, 变了: false });
    await 以(管, () => 标项目提成已线下结清(订单id, false));
    const 日志 = await prisma.auditLog.findMany({ where: { entity: "Project", entityId: 订单id }, orderBy: { at: "asc" } });
    expect(日志.map((x) => x.action)).toEqual(["commission-offline", "commission-offline-undo"]);
    expect(日志[0]).toMatchObject({ userId: 管.id });
  });
});

describe("谁能标", () => {
  it("非系统管理员（负责人、别的销售、销售管理）调接口被拒，标记不变", async () => {
    for (const u of [乙, 丙, 经理]) {
      expect(await 以(u, () => 标项目提成已线下结清(订单id, true))).toEqual({ ok: false, error: 只有系统管理员能标话 });
    }
    expect((await 标记(订单id)).commissionOfflineSettledAt).toBeNull();
    await 以(管, () => 标项目提成已线下结清(订单id, true));
    expect(await 以(乙, () => 标项目提成已线下结清(订单id, false))).toEqual({ ok: false, error: 只有系统管理员能标话 });
    expect((await 标记(订单id)).commissionOfflineSettledAt).not.toBeNull();
  });

  it("系统管理员看到「能标」；负责人看不到", async () => {
    expect((await 以(管, () => 卡(管, 订单id)))?.能标线下结清).toBe(true);
    expect((await 以(乙, () => 卡(乙, 订单id)))?.能标线下结清).toBe(false);
  });

  it("已经固定了实际提成的不能标", async () => {
    await 以(乙, () => 存项目底价(乙, 订单id, 100000));
    expect(await 以(管, () => 标项目提成已线下结清(订单id, true))).toMatchObject({ ok: false, error: expect.stringContaining("已经固定") });
    expect((await 标记(订单id)).commissionOfflineSettledAt).toBeNull();
    expect((await 以(管, () => 卡(管, 订单id)))?.能标线下结清).toBe(false);
  });

  it("项目不在：回「不在了」", async () => {
    expect(await 以(管, () => 标项目提成已线下结清("nope", true))).toMatchObject({ ok: false, error: expect.stringContaining("不在了") });
  });
});

describe("合并项目时标记跟着走", () => {
  it("被并的带标记、留下的没带：标记带到留下的；撤回合并清回", async () => {
    const A = (await prisma.project.create({ data: { name: "留下", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
    const B = (await prisma.project.create({ data: { name: "被并", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
    await 以(管, () => 标项目提成已线下结清(B, true));
    const r = await 执行项目合并(prisma, A, B, { id: 乙.id, name: 乙.name, role: "SALES" }, { 已核未开票: true });
    if (!r.ok) throw new Error(r.error);
    expect((await 标记(A)).commissionOfflineSettledAt).not.toBeNull();
    expect((await 标记(A)).commissionOfflineSettledById).toBe(管.id);
    const 撤 = await 撤回项目合并(prisma, r.mergeId, { id: 乙.id, name: 乙.name, role: "SALES" });
    expect(撤.ok).toBe(true);
    expect((await 标记(A)).commissionOfflineSettledAt).toBeNull();
  });

  it("留下的本来就带标记：合并不动它，撤回也不清", async () => {
    const A = (await prisma.project.create({ data: { name: "留下", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
    const B = (await prisma.project.create({ data: { name: "被并", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
    await 以(管, () => 标项目提成已线下结清(A, true));
    await 以(管, () => 标项目提成已线下结清(B, true));
    const 前 = (await 标记(A)).commissionOfflineSettledAt;
    const r = await 执行项目合并(prisma, A, B, { id: 乙.id, name: 乙.name, role: "SALES" }, { 已核未开票: true });
    if (!r.ok) throw new Error(r.error);
    expect((await 标记(A)).commissionOfflineSettledAt).toEqual(前);
    await 撤回项目合并(prisma, r.mergeId, { id: 乙.id, name: 乙.name, role: "SALES" });
    expect((await 标记(A)).commissionOfflineSettledAt).toEqual(前);
  });

  it("两边都没标：合并后留下的也没标", async () => {
    const A = (await prisma.project.create({ data: { name: "留下", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
    const B = (await prisma.project.create({ data: { name: "被并", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
    const r = await 执行项目合并(prisma, A, B, { id: 乙.id, name: 乙.name, role: "SALES" }, { 已核未开票: true });
    expect(r.ok).toBe(true);
    expect((await 标记(A)).commissionOfflineSettledAt).toBeNull();
  });
});
