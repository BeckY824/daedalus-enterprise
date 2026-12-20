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
import { 标项目提成已线下结清, 判项目提成待判定 } from "@/app/(app)/projects/actions";
import { 线下结清文案, 只有系统管理员能标话 } from "@/lib/project/commission-offline";
import { 执行项目合并, 撤回项目合并 } from "@/lib/enterprise/project-merge";
import * as 通知件 from "@/lib/enterprise/notify";
import { 带签约 } from "./sign-date-fixture";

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
    expect(await 以(乙, () => 改节点(乙, id, { phase: "订单", node: "生产备货" }, undefined, 带签约))).toMatchObject({ ok: true });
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

  it("待判定也跟着走：被并的待判定、留下的没带 → 带过去，撤回清回；被并的线下结清、留下的已是待判定 → 不动（不升成线下结清），撤回也不动", async () => {
    const A = (await prisma.project.create({ data: { name: "留下", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
    const B = (await prisma.project.create({ data: { name: "被并", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, commissionOfflinePendingAt: new Date() } })).id;
    const 我 = { id: 乙.id, name: 乙.name, role: "SALES" };
    const r = await 执行项目合并(prisma, A, B, 我, { 已核未开票: true });
    if (!r.ok) throw new Error(r.error);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: A } })).commissionOfflinePendingAt).not.toBeNull();
    expect((await 撤回项目合并(prisma, r.mergeId, 我)).ok).toBe(true);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: A } })).commissionOfflinePendingAt).toBeNull();
    const A2 = (await prisma.project.create({ data: { name: "留下2", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, commissionOfflinePendingAt: new Date() } })).id;
    const B2 = (await prisma.project.create({ data: { name: "被并2", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
    await 以(管, () => 标项目提成已线下结清(B2, true));
    const r2 = await 执行项目合并(prisma, A2, B2, 我, { 已核未开票: true });
    if (!r2.ok) throw new Error(r2.error);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: A2 } })).toMatchObject({ commissionOfflinePendingAt: expect.any(Date), commissionOfflineSettledAt: null });
    expect((await 撤回项目合并(prisma, r2.mergeId, 我)).ok).toBe(true);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: A2 } })).toMatchObject({ commissionOfflinePendingAt: expect.any(Date), commissionOfflineSettledAt: null });
  });

  it("留下的已是待判定：被并的是待判定（两边都待判定）也不动；留下的待判定时刻不变", async () => {
    const 时 = new Date("2026-11-01T00:00:00Z");
    const A = (await prisma.project.create({ data: { name: "留下3", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, commissionOfflinePendingAt: 时 } })).id;
    const B = (await prisma.project.create({ data: { name: "被并3", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, commissionOfflinePendingAt: new Date() } })).id;
    const 我 = { id: 乙.id, name: 乙.name, role: "SALES" };
    const r = await 执行项目合并(prisma, A, B, 我, { 已核未开票: true });
    if (!r.ok) throw new Error(r.error);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: A } })).toMatchObject({ commissionOfflinePendingAt: 时, commissionOfflineSettledAt: null });
    expect((await 撤回项目合并(prisma, r.mergeId, 我)).ok).toBe(true);
    expect(await prisma.project.findUniqueOrThrow({ where: { id: A } })).toMatchObject({ commissionOfflinePendingAt: 时 });
  });

  it("两边都没标：合并后留下的也没标", async () => {
    const A = (await prisma.project.create({ data: { name: "留下", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
    const B = (await prisma.project.create({ data: { name: "被并", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id } })).id;
    const r = await 执行项目合并(prisma, A, B, { id: 乙.id, name: 乙.name, role: "SALES" }, { 已核未开票: true });
    expect(r.ok).toBe(true);
    expect((await 标记(A)).commissionOfflineSettledAt).toBeNull();
  });
});

describe("待判定（E-566 第三态）", () => {
  const 待判定订单 = async (node = "生产备货") => {
    const id = (await prisma.project.create({ data: { name: "编造老订单", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, phase: "订单", node, amount: 120000, acceptancePassed: true, balanceSettled: true, commissionOfflinePendingAt: new Date() } })).id;
    return id;
  };
  const 提醒 = () => prisma.entNotice.findMany({ where: { kind: "提成待判定" } });
  const 结清 = async (id: string) => { const r = await 以(乙, () => 改节点(乙, id, { phase: "订单", node: "尾款结算", result: "交付结清" })); if (!r.ok) throw new Error(`结清失败：${r.error}`); return r; };

  it("待判定 + 填底价：照存、不阻断，不固定、没有实际提成；卡上写待判定、不算预估", async () => {
    const id = await 待判定订单();
    expect(await 以(乙, () => 存项目底价(乙, id, 100000))).toMatchObject({ ok: true, 变了: true, 固定了: false });
    expect(await 提成(id)).toMatchObject({ basePrice: 100000, fixedAt: null, fixedTotal: null });
    const c = await 以(乙, () => 卡(乙, id));
    expect(c).toMatchObject({ 项目底价: 100000, 预估: null, 实际: null, 每人: [], 线下结清: null, 待判定: { 时刻: expect.any(String) }, 能判待判定: false });
  });

  it("结清（推到交付结清）：给负责人所在线的销售管理发提醒，销售自己不收；没打标的不发", async () => {
    const id = await 待判定订单("尾款结算");
    const 另 = await 待判定订单("尾款结算");
    await prisma.project.update({ where: { id: 另 }, data: { commissionOfflinePendingAt: null } });
    expect(await 结清(另)).toMatchObject({ ok: true });
    expect(await 提醒()).toHaveLength(0);
    const r = await 结清(id);
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true, 变了: true });
    const 们 = await 提醒();
    expect(们.map((n) => n.userId)).toEqual([经理.id]);
    expect(们[0]).toMatchObject({ link: `/projects/${id}`, readAt: null });
    expect(await 提成(id)).toBeNull();
  });

  it("提醒去重键按项目 + 打标时刻：同一次标记下结清 → 退回 → 再结清只一条；重新打待判定后再结清收第二条", async () => {
    const id = await 待判定订单("尾款结算");
    await 结清(id);
    expect(await 提醒()).toHaveLength(1);
    await prisma.project.update({ where: { id }, data: { result: null, closedAt: null } });
    await 结清(id);
    expect(await 提醒()).toHaveLength(1);
    await prisma.project.update({ where: { id }, data: { result: null, closedAt: null, commissionOfflinePendingAt: new Date(Date.now() + 60_000) } });
    await 结清(id);
    expect(await 提醒()).toHaveLength(2);
  });

  it("销售管理设了「只看某人」：不收结清提醒（收件人和能判的人对齐），提醒仍有人收", async () => {
    const { 只看某人键 } = await import("@/lib/enterprise/org-core");
    await setSetting(只看某人键, { [经理.id]: 乙.id });
    invalidateSettingsCache();
    忘掉企业版范围();
    const id = await 待判定订单("尾款结算");
    await 结清(id);
    const 们 = (await 提醒()).map((n) => n.userId);
    expect(们).not.toContain(经理.id);
    expect(们.length).toBeGreaterThan(0);
  });

  it("提醒发送抛错：结局推进照常成功，待判定标记不动", async () => {
    const id = await 待判定订单("尾款结算");
    const 坏 = vi.spyOn(通知件, "notify").mockRejectedValueOnce(new Error("通知挂了"));
    try {
      const r = await 结清(id);
      expect(r).toMatchObject({ ok: true, 变了: true });
      expect(坏).toHaveBeenCalled();
    } finally { 坏.mockRestore(); }
    expect(await prisma.project.findUniqueOrThrow({ where: { id }, select: { result: true, commissionOfflinePendingAt: true } })).toMatchObject({ result: "交付结清", commissionOfflinePendingAt: expect.any(Date) });
  });

  it("设了「只看某人」的销售管理：卡上没有判定按钮，调接口也被拒", async () => {
    const id = await 待判定订单("尾款结算");
    await 结清(id);
    const { 只看某人键 } = await import("@/lib/enterprise/org-core");
    await setSetting(只看某人键, { [经理.id]: 乙.id });
    invalidateSettingsCache();
    忘掉企业版范围();
    expect(await 以(经理, () => 卡(经理, id))).toBeNull(); // 看不了提成、也判不了：卡都不给
    expect(await 以(经理, () => 判项目提成待判定(id, "系统算"))).toMatchObject({ ok: false });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).commissionOfflinePendingAt).not.toBeNull();
  });

  it("结清后：销售看得到提示、没有按钮；销售管理有按钮；别的销售被拒", async () => {
    const id = await 待判定订单("尾款结算");
    await 结清(id);
    expect(await 以(乙, () => 卡(乙, id))).toMatchObject({ 待判定: expect.anything(), 能判待判定: false });
    expect(await 以(经理, () => 卡(经理, id))).toMatchObject({ 待判定: expect.anything(), 能判待判定: true });
    expect(await 以(管, () => 卡(管, id))).toMatchObject({ 能判待判定: true });
    expect(await 以(乙, () => 判项目提成待判定(id, "系统算"))).toMatchObject({ ok: false });
    expect(await 以(丙, () => 判项目提成待判定(id, "线下"))).toMatchObject({ ok: false });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).commissionOfflinePendingAt).not.toBeNull();
  });

  it("没结清就判：拒绝（项目还没交付结清）", async () => {
    const id = await 待判定订单();
    expect(await 以(经理, () => 判项目提成待判定(id, "线下"))).toMatchObject({ ok: false, error: expect.stringContaining("还没交付结清") });
  });

  it("选线下：变成「提成已线下结清」，待判定清掉，不固定，日志记", async () => {
    const id = await 待判定订单("尾款结算");
    await 以(乙, () => 存项目底价(乙, id, 100000));
    await 结清(id);
    expect(await 以(经理, () => 判项目提成待判定(id, "线下"))).toMatchObject({ ok: true, 变了: true });
    const p = await prisma.project.findUniqueOrThrow({ where: { id } });
    expect(p).toMatchObject({ commissionOfflinePendingAt: null, commissionOfflineSettledById: 经理.id });
    expect(p.commissionOfflineSettledAt).not.toBeNull();
    expect(await 提成(id)).toMatchObject({ fixedAt: null });
    expect(await 以(乙, () => 卡(乙, id))).toMatchObject({ 线下结清: expect.anything(), 待判定: null });
    const 日 = await prisma.auditLog.findFirst({ where: { entityId: id, action: "commission-pending-offline" } });
    expect(日).toMatchObject({ userId: 经理.id });
    // 再判一次：已经不是待判定了
    expect(await 以(经理, () => 判项目提成待判定(id, "线下"))).toMatchObject({ ok: false });
  });

  it("选系统算：去掉标记，当场按系统规则固定实际提成（底价已填），日志记固定了", async () => {
    const id = await 待判定订单("尾款结算");
    await 以(乙, () => 存项目底价(乙, id, 100000));
    await 结清(id);
    expect(await 以(管, () => 判项目提成待判定(id, "系统算"))).toMatchObject({ ok: true, 变了: true, 固定了: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).commissionOfflinePendingAt).toBeNull();
    expect(await 提成(id)).toMatchObject({ fixedAt: expect.any(Date), fixedTotal: 8000 });
    const 日 = await prisma.auditLog.findFirst({ where: { entityId: id, action: "commission-pending-system" } });
    expect(JSON.parse(日!.detail ?? "{}")).toMatchObject({ 选择: "系统算", 固定了: true });
  });

  it("选系统算但底价没填：去掉标记、不固定；之后填底价照常固定", async () => {
    const id = await 待判定订单("尾款结算");
    await 结清(id);
    expect(await 以(经理, () => 判项目提成待判定(id, "系统算"))).toMatchObject({ ok: true, 固定了: false });
    expect(await 提成(id)).toBeNull();
    expect(await 以(乙, () => 存项目底价(乙, id, 100000))).toMatchObject({ ok: true, 固定了: true });
  });

  it("别条线的销售管理收不到、不能判；这条线没有销售管理时发给系统管理员", async () => {
    const 外 = await 造人("mg2", "测试外线销售管理", "SALES", "sales_mgr");
    await prisma.entMember.update({ where: { userId: 外.id }, data: { line: "外贸" } });
    await prisma.entMember.update({ where: { userId: 经理.id }, data: { line: null } });
    忘掉企业版范围();
    const id = await 待判定订单("尾款结算");
    await 结清(id);
    expect((await 提醒()).map((n) => n.userId)).toEqual([经理.id]);
    expect(await 以(外, () => 判项目提成待判定(id, "线下"))).toMatchObject({ ok: false });
    await prisma.entMember.update({ where: { userId: 经理.id }, data: { bizRole: "sales" } });
    忘掉企业版范围();
    const id2 = await 待判定订单("尾款结算");
    await 结清(id2);
    expect((await 提醒()).filter((n) => n.link === `/projects/${id2}`).map((n) => n.userId)).toEqual([管.id]);
  });

  it("系统管理员直接标线下结清也行（清掉待判定）", async () => {
    const id = await 待判定订单();
    expect(await 以(管, () => 标项目提成已线下结清(id, true))).toMatchObject({ ok: true, 变了: true });
    expect(await prisma.project.findUniqueOrThrow({ where: { id }, select: { commissionOfflinePendingAt: true, commissionOfflineSettledAt: true } }))
      .toMatchObject({ commissionOfflinePendingAt: null, commissionOfflineSettledAt: expect.any(Date) });
  });

  it("待判定的项目进订单（赢单）也不固定", async () => {
    const id = (await prisma.project.create({ data: { name: "编造商机", customerId: 客户id, ownerId: 乙.id, creatorId: 乙.id, phase: "商机", node: "首款支付", amount: 120000, commissionOfflinePendingAt: new Date() } })).id;
    await prisma.entCommission.create({ data: { projectId: id, basePrice: 100000, updatedById: 乙.id } });
    expect(await 以(乙, () => 改节点(乙, id, { phase: "订单", node: "生产备货" }, undefined, 带签约))).toMatchObject({ ok: true });
    expect(await 提成(id)).toMatchObject({ basePrice: 100000, fixedAt: null });
  });
});
