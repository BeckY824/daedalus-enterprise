/**
 * 财务「开票」列表（E-593 一，lib/project/invoice-list.ts + app/(app)/invoicing/actions.ts）：
 *   财务和系统管理员能列全部订单（含看不到的客户的），接口只返回 客户 / 订单号 / 金额 / 开票状态（没有沟通、提成、联系人、负责人），
 *   能勾、能取消（30 天规则照现有）且留操作日志；销售 / 市场 / 销管一律 403；财务原有可见范围不放宽（项目详情照旧看不到别人的）。
 * 测试数据都是编的。
 */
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
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 已开票撤回天数 } from "@/lib/project/invoiced";
import { 读开票页, 能用开票列表, 没权限话 } from "@/lib/project/invoice-list";
import { 勾开票列表 } from "@/app/(app)/invoicing/actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, name: string, role: string, bizRole: string, deptId: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null, deptId } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 天 = 86_400_000;

// 开票名单是按人写死的产品常量（E-618）：测试用自己造的账号 id 临时加进去，用完还原
const 原开票财务 = [...开票列表财务];
let 管: 人, 销售: 人, 财务: 人, 销管: 人, 市场: 人;
let 看得到的: string, 看不到的: string, 已结束的: string, 公海的: string, 线索的: string, 丢单的: string;
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 财务中心 = await prisma.entDept.create({ data: { name: "编造财务中心" } });
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务乙", "SALES", "sales", 财务中心.id);
  销管 = await 造人("sm", "测试销管", "SALES", "sales_mgr");
  市场 = await 造人("mk", "测试市场", "SALES", "marketing_mgr");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c1 = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 财务.id } });
  const c2 = await prisma.customer.create({ data: { name: "编造客户二", phone: "13900000002", salesOwnerId: 销售.id, remark: "机密备注" } });
  看得到的 = (await prisma.project.create({ data: { name: "编造订单一", customerId: c1.id, ownerId: 财务.id, creatorId: 财务.id, amount: 100, phase: "订单", node: "合同签订" } })).id;
  看不到的 = (await prisma.project.create({ data: { name: "编造订单二", customerId: c2.id, ownerId: 销售.id, creatorId: 销售.id, amount: 2500, remark: "沟通机密", phase: "订单", node: "合同签订" } })).id;
  const 造 = async (name: string, data: Record<string, unknown>) => (await prisma.project.create({ data: { name, customerId: c2.id, ownerId: 销售.id, creatorId: 销售.id, amount: 10, ...data } as never })).id;
  已结束的 = await 造("编造订单三", { phase: "订单", node: "尾款结算", result: "交付结清" });
  公海的 = await 造("编造订单四", { phase: "订单", node: "合同签订", pooledAt: new Date() });
  线索的 = await 造("编造线索五", { phase: "线索", node: "潜客培育" });
  丢单的 = await 造("编造丢单六", { phase: "订单", node: "合同签订", result: "丢单" });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); vi.unstubAllEnvs(); invalidateSettingsCache(); });
const 日志 = (id: string) => prisma.auditLog.findMany({ where: { entity: "Project", entityId: id, action: { in: ["invoice", "invoice-undo"] } }, orderBy: { at: "asc" } });

describe("财务开票列表", () => {
  it("财务能列已成交的订单（含已结束的），包括看不到的客户的；系统管理员也能；公海里的、线索、丢单的不列", async () => {
    for (const u of [财务, 管]) {
      const r = await 以(u, () => 读开票页(u, {}));
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.总数).toBe(3);
      expect(r.行.map((x) => x.订单号).sort()).toEqual(["编造订单一", "编造订单三", "编造订单二"]);
      expect(r.行.find((x) => x.订单号 === "编造订单二")).toMatchObject({ 客户: "编造客户二", 金额: 2500, 金额来源: "金额", 已开票: false });
    }
  });

  it("只读管理员身份的财务：能进开票列表、能勾 / 取消别的客户的订单（只改开票状态）；非财务的只读管理员仍 403", async () => {
    const 只读财务 = await 造人("rof", "测试只读财务", "SALES", "admin");
    const 只读非财务 = await 造人("ron", "测试只读甲", "SALES", "admin");
    开票列表财务.add(只读财务.id);
    await setSetting(可标已开票键, [财务.id, 只读财务.id]);
    invalidateSettingsCache();
    忘掉企业版范围();
    expect(await 以(只读财务, () => 能用开票列表(只读财务))).toBe(true);
    const r = await 以(只读财务, () => 读开票页(只读财务, {}));
    expect(r.ok && r.总数).toBe(3);
    expect(r.ok && r.能勾).toBe(true);
    expect(await 以(只读财务, () => 勾开票列表(看不到的, true))).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 看不到的 } })).invoicedById).toBe(只读财务.id);
    expect(await 以(只读财务, () => 勾开票列表(看不到的, false))).toMatchObject({ ok: true, 变了: true });
    expect((await 日志(看不到的)).map((a) => a.action)).toEqual(["invoice", "invoice-undo"]);
    expect(await 以(只读非财务, () => 能用开票列表(只读非财务))).toBe(false);
    expect(await 以(只读非财务, () => 勾开票列表(看不到的, true))).toMatchObject({ ok: false });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 看不到的 } })).invoiced).toBe(false);
  });

  it("职位 / 部门含「财务」但不在写死名单的人：进不了开票列表、勾不了（E-618）；名单里的人停用后也进不了", async () => {
    const 部门财务 = await 造人("fd", "测试部门财务", "SALES", "sales", (await prisma.entDept.findFirstOrThrow({ where: { name: "编造财务中心" } })).id);
    const 职位财务 = await 造人("ft", "测试职位财务", "SALES", "sales");
    await prisma.user.update({ where: { id: 职位财务.id }, data: { title: "财务主管" } });
    const 只读职位财务 = await 造人("fr", "测试只读职位财务", "SALES", "admin");
    await prisma.user.update({ where: { id: 只读职位财务.id }, data: { title: "财务" } });
    await setSetting(可标已开票键, [部门财务.id, 职位财务.id, 只读职位财务.id]);
    invalidateSettingsCache();
    忘掉企业版范围();
    for (const u of [部门财务, 职位财务, 只读职位财务]) {
      expect(await 以(u, () => 能用开票列表(u))).toBe(false);
      expect(await 以(u, () => 读开票页(u, {}))).toEqual({ ok: false, status: 403, error: 没权限话 });
      expect(await 以(u, () => 勾开票列表(看不到的, true))).toEqual({ ok: false, error: 没权限话 });
    }
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 看不到的 } })).invoiced).toBe(false);
    // 名单里的人停用后进不了
    expect(await 以(财务, () => 能用开票列表(财务))).toBe(true);
    await prisma.user.update({ where: { id: 财务.id }, data: { active: false } });
    invalidateSettingsCache();
    忘掉企业版范围();
    expect(await 以(财务, () => 能用开票列表(财务))).toBe(false);
  });

  it("没成交的不列也勾不了：公海里的、线索阶段的、丢单的", async () => {
    const r = await 以(财务, () => 读开票页(财务, {}));
    const 名 = r.ok ? r.行.map((x) => x.订单号) : [];
    for (const 不该有 of ["编造订单四", "编造线索五", "编造丢单六"]) expect(名).not.toContain(不该有);
    // 已结束（交付结清）的照样能勾
    expect(await 以(财务, () => 勾开票列表(已结束的, true))).toEqual({ ok: true, 变了: true });
    for (const id of [公海的, 线索的, 丢单的]) {
      expect((await 以(财务, () => 勾开票列表(id, true))).ok).toBe(false);
      expect((await prisma.project.findUniqueOrThrow({ where: { id } })).invoiced).toBe(false);
    }
  });

  it("接口只返回四样（客户 / 订单号 / 金额 / 开票状态）：没有沟通、提成、联系方式、负责人、备注", async () => {
    const r = await 以(财务, () => 读开票页(财务, {}));
    if (!r.ok) throw new Error("应该放行");
    for (const 行 of r.行) expect(Object.keys(行).sort()).toEqual(["id", "客户", "取消不给", "已开票", "币种", "订单号", "金额", "金额来源"].sort());
    const 文 = JSON.stringify(r);
    for (const 不该有 of ["13900000002", "机密备注", "沟通机密", "测试销售甲", "ownerId", "commission", "remark", "phone"]) expect(文).not.toContain(不该有);
  });

  it("金额列：合同金额优先（币种取合同币种）、没填回落金额、都空为空", async () => {
    const 客 = (await prisma.project.findUniqueOrThrow({ where: { id: 看不到的 } })).customerId;
    const 造 = async (name: string, data: Record<string, unknown>) => (await prisma.project.create({ data: { name, customerId: 客, ownerId: 销售.id, creatorId: 销售.id, ...data } as never })).id;
    const 甲 = await 造("编造金额甲", { phase: "订单", node: "合同签订", amount: 10, contractAmount: 888, contractCurrency: "USD" });
    const 乙 = await 造("编造金额乙", { phase: "订单", node: "合同签订", amount: 77 });
    const 丙 = await 造("编造金额丙", { phase: "订单", node: "合同签订", amount: 0 });
    const r = await 以(财务, () => 读开票页(财务, { pageSize: "100" } as never));
    if (!r.ok) throw new Error("应该放行");
    const 找 = (n: string) => r.行.find((x) => x.订单号 === n);
    expect(找("编造金额甲")).toMatchObject({ 金额: 888, 金额来源: "合同金额", 币种: "USD" });
    expect(找("编造金额乙")).toMatchObject({ 金额: 77, 金额来源: "金额" });
    expect(找("编造金额丙")).toMatchObject({ 金额: null, 金额来源: null });
    expect([甲, 乙, 丙].length).toBe(3);
  });

  it("按开票状态、时间筛，翻页", async () => {
    await 以(财务, () => 勾开票列表(看不到的, true));
    const 已 = await 以(财务, () => 读开票页(财务, { 状态: "yes" }));
    const 未 = await 以(财务, () => 读开票页(财务, { 状态: "no" }));
    expect(已.ok && 已.行.map((x) => x.订单号)).toEqual(["编造订单二"]);
    expect(未.ok && 未.行.map((x) => x.订单号).sort()).toEqual(["编造订单一", "编造订单三"]);
    const 页 = await 以(财务, () => 读开票页(财务, { pageSize: 10, page: 2 }));
    expect(页.ok && 页.行).toHaveLength(0);
    expect(页.ok && 页.总数).toBe(3);
    const 段 = await 以(财务, () => 读开票页(财务, { from: "2000-01-01", to: "2000-01-02" }));
    expect(段.ok && 段.总数).toBe(0);
  });

  it("销售 / 市场 / 销管调用一律 403，也勾不了", async () => {
    for (const u of [销售, 销管, 市场]) {
      const r = await 以(u, () => 读开票页(u, {}));
      expect(r).toEqual({ ok: false, status: 403, error: 没权限话 });
      expect(await 以(u, () => 能用开票列表(u))).toBe(false);
      expect(await 以(u, () => 勾开票列表(看不到的, true))).toEqual({ ok: false, error: 没权限话 });
    }
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 看不到的 } })).invoiced).toBe(false);
  });
});

describe("勾 / 取消", () => {
  it("财务能勾别的客户的订单：只改开票状态，留日志（谁、哪张订单、勾）", async () => {
    const 前 = await prisma.project.findUniqueOrThrow({ where: { id: 看不到的 } });
    expect(await 以(财务, () => 勾开票列表(看不到的, true))).toEqual({ ok: true, 变了: true });
    const 后 = await prisma.project.findUniqueOrThrow({ where: { id: 看不到的 } });
    expect(后).toMatchObject({ invoiced: true, invoicedById: 财务.id });
    // 除了三个开票字段和更新时间，别的一格不动
    const 去 = (p: Record<string, unknown>) => { const { invoiced, invoicedById, invoicedAt, updatedAt, ...余 } = p; void invoiced; void invoicedById; void invoicedAt; void updatedAt; return 余; };
    expect(去(后)).toEqual(去(前));
    const 痕 = await 日志(看不到的);
    expect(痕).toHaveLength(1);
    expect(痕[0]).toMatchObject({ action: "invoice", userId: 财务.id, entityId: 看不到的 });
    expect(痕[0].summary).toContain("编造订单二");
  });

  describe("取消（E-599 三.3：30 天内财务自己能取消，超过 30 天只有系统管理员）", () => {
    // 只钉 Date：数据库仍走真实异步
    beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-01T10:00:00+08:00")); });
    afterEach(() => { vi.useRealTimers(); });

    it("30 天内：财务能取消并留日志；系统管理员也能", async () => {
      await 以(财务, () => 勾开票列表(看不到的, true));
      const 行 = await 以(财务, () => 读开票页(财务, { 状态: "yes" }));
      expect(行.ok && 行.行[0].取消不给).toBeNull();
      const 走 = () => vi.setSystemTime(new Date(Date.now() + 60_000));
      走();
      expect(await 以(财务, () => 勾开票列表(看不到的, false))).toEqual({ ok: true, 变了: true });
      走();
      await 以(财务, () => 勾开票列表(看不到的, true));
      走();
      expect(await 以(管, () => 勾开票列表(看不到的, false))).toEqual({ ok: true, 变了: true });
      expect((await 日志(看不到的)).map((a) => a.action)).toEqual(["invoice", "invoice-undo", "invoice", "invoice-undo"]);
    });

    it("第 30 天整还能取消，超过一毫秒财务不能（话写超过 30 天，请找系统管理员），系统管理员能；服务端判，不靠界面", async () => {
      await 以(财务, () => 勾开票列表(看不到的, true));
      vi.setSystemTime(new Date(Date.now() + 已开票撤回天数 * 天));
      expect((await 以(财务, () => 读开票页(财务, { 状态: "yes" }))).ok).toBe(true);
      const 整 = await 以(财务, () => 读开票页(财务, { 状态: "yes" }));
      expect(整.ok && 整.行[0].取消不给).toBeNull();
      vi.setSystemTime(new Date(Date.now() + 1));
      const 过 = await 以(财务, () => 读开票页(财务, { 状态: "yes" }));
      expect(过.ok && 过.行[0].取消不给).toBe(`超过 ${已开票撤回天数} 天，请找系统管理员`);
      expect(await 以(财务, () => 勾开票列表(看不到的, false))).toEqual({ ok: false, error: `超过 ${已开票撤回天数} 天，请找系统管理员` });
      expect((await prisma.project.findUniqueOrThrow({ where: { id: 看不到的 } })).invoiced).toBe(true);
      expect(await 以(管, () => 勾开票列表(看不到的, false))).toEqual({ ok: true, 变了: true });
      expect((await prisma.project.findUniqueOrThrow({ where: { id: 看不到的 } })).invoiced).toBe(false);
    });
  });

  it("财务的可见范围不放宽：别人客户的订单详情照旧读不到", async () => {
    await 以(财务, () => 勾开票列表(看不到的, true));
    expect(await 以(财务, () => prisma.project.findUnique({ where: { id: 看不到的 } }))).toBeNull();
    expect(await 以(财务, () => prisma.project.findUnique({ where: { id: 看得到的 } }))).not.toBeNull();
    expect(await 以(财务, () => prisma.customer.findUnique({ where: { name: "编造客户二" } as never }).catch(() => null))).toBeNull();
  });
});
