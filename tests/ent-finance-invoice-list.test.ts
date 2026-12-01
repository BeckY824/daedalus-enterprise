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

let 管: 人, 销售: 人, 财务: 人, 销管: 人, 市场: 人;
let 看得到的: string, 看不到的: string;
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
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c1 = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 财务.id } });
  const c2 = await prisma.customer.create({ data: { name: "编造客户二", phone: "13900000002", salesOwnerId: 销售.id, remark: "机密备注" } });
  看得到的 = (await prisma.project.create({ data: { name: "编造订单一", customerId: c1.id, ownerId: 财务.id, creatorId: 财务.id, amount: 100 } })).id;
  看不到的 = (await prisma.project.create({ data: { name: "编造订单二", customerId: c2.id, ownerId: 销售.id, creatorId: 销售.id, amount: 2500, remark: "沟通机密" } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });
const 日志 = (id: string) => prisma.auditLog.findMany({ where: { entity: "Project", entityId: id, action: { in: ["invoice", "invoice-undo"] } }, orderBy: { at: "asc" } });

describe("财务开票列表", () => {
  it("财务能列全部订单，包括看不到的客户的；系统管理员也能", async () => {
    for (const u of [财务, 管]) {
      const r = await 以(u, () => 读开票页(u, {}));
      expect(r.ok).toBe(true);
      if (!r.ok) continue;
      expect(r.总数).toBe(2);
      expect(r.行.map((x) => x.订单号).sort()).toEqual(["编造订单一", "编造订单二"]);
      expect(r.行.find((x) => x.订单号 === "编造订单二")).toMatchObject({ 客户: "编造客户二", 金额: 2500, 已开票: false });
    }
  });

  it("接口只返回四样（客户 / 订单号 / 金额 / 开票状态）：没有沟通、提成、联系方式、负责人、备注", async () => {
    const r = await 以(财务, () => 读开票页(财务, {}));
    if (!r.ok) throw new Error("应该放行");
    for (const 行 of r.行) expect(Object.keys(行).sort()).toEqual(["id", "客户", "取消不给", "已开票", "币种", "订单号", "金额"].sort());
    const 文 = JSON.stringify(r);
    for (const 不该有 of ["13900000002", "机密备注", "沟通机密", "测试销售甲", "ownerId", "commission", "remark", "phone"]) expect(文).not.toContain(不该有);
  });

  it("按开票状态、时间筛，翻页", async () => {
    await 以(财务, () => 勾开票列表(看不到的, true));
    const 已 = await 以(财务, () => 读开票页(财务, { 状态: "yes" }));
    const 未 = await 以(财务, () => 读开票页(财务, { 状态: "no" }));
    expect(已.ok && 已.行.map((x) => x.订单号)).toEqual(["编造订单二"]);
    expect(未.ok && 未.行.map((x) => x.订单号)).toEqual(["编造订单一"]);
    const 页 = await 以(财务, () => 读开票页(财务, { pageSize: 10, page: 2 }));
    expect(页.ok && 页.行).toHaveLength(0);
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

  it("取消：系统管理员 30 天内能取消并留日志；财务按现有规则不能；超过 30 天谁都不能", async () => {
    await 以(财务, () => 勾开票列表(看不到的, true));
    const 财务取消 = await 以(财务, () => 勾开票列表(看不到的, false));
    expect(财务取消.ok).toBe(false);
    const 行 = await 以(财务, () => 读开票页(财务, { 状态: "yes" }));
    expect(行.ok && 行.行[0].取消不给).toContain("只有系统管理员");
    expect(await 以(管, () => 勾开票列表(看不到的, false))).toEqual({ ok: true, 变了: true });
    expect((await 日志(看不到的)).map((a) => a.action)).toEqual(["invoice", "invoice-undo"]);
    // 重新勾后把勾的时刻改到 31 天前：管理员也取消不了
    await 以(财务, () => 勾开票列表(看不到的, true));
    await prisma.project.update({ where: { id: 看不到的 }, data: { invoicedAt: new Date(Date.now() - (已开票撤回天数 + 1) * 天) } });
    const 过 = await 以(管, () => 勾开票列表(看不到的, false));
    expect(过.ok).toBe(false);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 看不到的 } })).invoiced).toBe(true);
  });

  it("财务的可见范围不放宽：别人客户的订单详情照旧读不到", async () => {
    await 以(财务, () => 勾开票列表(看不到的, true));
    expect(await 以(财务, () => prisma.project.findUnique({ where: { id: 看不到的 } }))).toBeNull();
    expect(await 以(财务, () => prisma.project.findUnique({ where: { id: 看得到的 } }))).not.toBeNull();
    expect(await 以(财务, () => prisma.customer.findUnique({ where: { name: "编造客户二" } as never }).catch(() => null))).toBeNull();
  });
});
