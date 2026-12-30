/**
 * 财务「开票」列表（E-593 一，packs/finance/lib/invoice-list.ts + packs/finance/ui/invoicing/actions.ts）：
 *   财务和系统管理员能列全部订单（含看不到的客户的），接口只返回 客户 / 订单号 / 可开票金额（及明细）/ 开票状态（没有沟通、提成、联系人、负责人），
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
import { 写能力开关 } from "@/lib/capability-store";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 已开票撤回天数 } from "@/packs/finance/lib/invoiced";
import { 读开票页, 能用开票列表, 没权限话 } from "@/packs/finance/lib/invoice-list";
import { 勾开票列表, 改开票金额 } from "@/packs/finance/ui/invoicing/actions";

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
      expect(r.行.find((x) => x.订单号 === "编造订单二")).toMatchObject({ 客户: "编造客户二", 可开票金额: null, 已手改: false, 已开票: false });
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

  // M-金额-04
  it("「财务管理」开着才带「开票」字段（已开票金额、开票%）；关着每行的字段和原来逐字段一样", async () => {
    const 原字段 = ["id", "客户Id", "客户", "取消不给", "已开票", "币种", "订单号", "可开票金额", "已手改", "合同金额", "居间费", "其他费用"].sort();
    try {
      await 写能力开关("finance-mgmt", false);
      const 关 = await 以(财务, () => 读开票页(财务, {}));
      if (!关.ok) throw new Error("应该放行");
      // 关着整页返回逐键和原来一样：不多带「有开票金额列」
      expect(Object.keys(关).sort()).toEqual(["ok", "总数", "能勾", "行", "页", "每页"].sort());
      for (const 行 of 关.行) expect(Object.keys(行).sort()).toEqual(原字段);
      await 写能力开关("finance-mgmt", true);
      const 开 = await 以(财务, () => 读开票页(财务, {}));
      if (!开.ok) throw new Error("应该放行");
      expect(开.有开票金额列).toBe(true);
      for (const 行 of 开.行) expect(Object.keys(行).sort()).toEqual([...原字段, "开票"].sort());
    } finally { await 写能力开关("finance-mgmt", false); }
  });

  it("开票列表「开票%」表头说明和分母同一口径：写可开票金额，不再写结算金额", async () => {
    const { readFileSync } = await import("node:fs");
    const 文 = readFileSync("src/packs/finance/ui/invoicing/InvoicingView.tsx", "utf8");
    expect(文).toContain("已开票金额 ÷ 可开票金额；可开票金额没有或不大于 0 时不算");
    expect(文).not.toContain("已确认的结算金额");
  });

  it("开票%：分母 = 可开票金额（合同金额 − 居间费 − 其他费用，手改以手改值为准），不看结算金额和结算状态；合同金额没填 = null", async () => {
    try {
      await 写能力开关("finance-mgmt", true);
      const 取 = async () => {
        const r = await 以(财务, () => 读开票页(财务, {}));
        if (!r.ok) throw new Error("应该放行");
        return r.行.find((x) => x.订单号 === "编造订单一")?.开票;
      };
      // 合同金额没填：「—」；结算金额再大也不拿来算
      await prisma.project.update({ where: { id: 看得到的 }, data: { contractCurrency: "CNY", currency: "CNY", settleAmount: 200, settleCurrency: "CNY", settleStatus: "已确认", invoicedAmount: 100 } });
      expect(await 取()).toMatchObject({ 已开票金额: 100, 开票比: null });
      // 合同 400 − 居间费 100 − 其他 100 = 可开票 200：待确认也算
      await prisma.project.update({ where: { id: 看得到的 }, data: { contractAmount: 400, brokerFee: 100, otherFee: 100, settleStatus: "待确认" } });
      expect(await 取()).toMatchObject({ 已开票金额: 100, 开票比: 50 });
      await prisma.project.update({ where: { id: 看得到的 }, data: { settleAmount: null, settleStatus: null } });
      expect(await 取()).toMatchObject({ 开票比: 50 });
      // 财务手改可开票金额 = 400：跟着手改值走
      await prisma.project.update({ where: { id: 看得到的 }, data: { invoiceAmountOverride: 400 } });
      expect(await 取()).toMatchObject({ 开票比: 25 });
    } finally { await 写能力开关("finance-mgmt", false); }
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

  it("接口只返回开票要的几样（客户 / 订单号 / 可开票金额及明细 / 开票状态）：没有沟通、提成、联系方式、负责人、备注", async () => {
    const r = await 以(财务, () => 读开票页(财务, {}));
    if (!r.ok) throw new Error("应该放行");
    for (const 行 of r.行) expect(Object.keys(行).sort()).toEqual(["id", "客户Id", "客户", "取消不给", "已开票", "币种", "订单号", "可开票金额", "已手改", "合同金额", "居间费", "其他费用"].sort());
    const 文 = JSON.stringify(r);
    for (const 不该有 of ["13900000002", "机密备注", "沟通机密", "测试销售甲", "ownerId", "commission", "remark", "phone"]) expect(文).not.toContain(不该有);
  });

  it("可开票金额（E-628）：合同金额 − 居间费 − 其他费用，空费用按 0、币种跟合同金额；合同金额空整格为空；明细带合同金额、居间费、其他费用", async () => {
    const 客 = (await prisma.project.findUniqueOrThrow({ where: { id: 看不到的 } })).customerId;
    const 造 = async (name: string, data: Record<string, unknown>) => (await prisma.project.create({ data: { name, customerId: 客, ownerId: 销售.id, creatorId: 销售.id, ...data } as never })).id;
    await 造("编造金额甲", { phase: "订单", node: "合同签订", amount: 10, contractAmount: 1000, contractCurrency: "USD", brokerFee: 100.1, otherFee: 50.2 });
    await 造("编造金额乙", { phase: "订单", node: "合同签订", amount: 77, contractAmount: 500, brokerFee: 20 });
    await 造("编造金额丙", { phase: "订单", node: "合同签订", amount: 88 });
    await 造("编造金额丁", { phase: "订单", node: "合同签订", amount: 5, brokerFee: 9 });
    const r = await 以(财务, () => 读开票页(财务, { pageSize: "100" } as never));
    if (!r.ok) throw new Error("应该放行");
    const 找 = (n: string) => r.行.find((x) => x.订单号 === n);
    expect(找("编造金额甲")).toMatchObject({ 可开票金额: 849.7, 已手改: false, 币种: "USD", 合同金额: 1000, 居间费: 100.1, 其他费用: 50.2 });
    expect(找("编造金额乙")).toMatchObject({ 可开票金额: 480, 居间费: 20, 其他费用: null });
    // 合同金额空：不回落「金额」，整格为空（填了居间费也一样）
    expect(找("编造金额丙")).toMatchObject({ 可开票金额: null, 合同金额: null });
    expect(找("编造金额丁")).toMatchObject({ 可开票金额: null, 居间费: 9 });
  });

  describe("财务手改可开票金额（E-628）", () => {
    const 改单 = async () => {
      const 客 = (await prisma.project.findUniqueOrThrow({ where: { id: 看不到的 } })).customerId;
      return (await prisma.project.create({ data: { name: "编造手改单", customerId: 客, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "合同签订", amount: 1, contractAmount: 1000, contractCurrency: "CNY", brokerFee: 100, otherFee: 50 } as never })).id;
    };
    const 手改日志 = (id: string) => prisma.auditLog.findMany({ where: { entity: "Project", entityId: id, action: "invoice-amount" }, orderBy: { at: "asc" } });
    const 列 = async (id: string) => { const r = await 以(财务, () => 读开票页(财务, { pageSize: "100" } as never)); if (!r.ok) throw new Error("应该放行"); return r.行.find((x) => x.id === id)!; };

    it("必须填原因：空原因、全空白不给改；原因超长不给改；负数不给改", async () => {
      const id = await 改单();
      for (const 因 of ["", "   "]) expect(await 以(财务, () => 改开票金额(id, 800, 因))).toMatchObject({ ok: false, error: expect.stringContaining("原因") });
      expect(await 以(财务, () => 改开票金额(id, 800, "字".repeat(201)))).toMatchObject({ ok: false });
      expect(await 以(财务, () => 改开票金额(id, -1, "核对过"))).toMatchObject({ ok: false });
      expect((await prisma.project.findUniqueOrThrow({ where: { id } })).invoiceAmountOverride).toBeNull();
      expect(await 手改日志(id)).toHaveLength(0);
    });

    it("手改：显示以手改值为准并标已手改；操作日志记改前、改后、原因、操作人、时刻；改合同金额 / 居间费不再影响手改值", async () => {
      const id = await 改单();
      expect((await 列(id)).可开票金额).toBe(850);
      expect(await 以(财务, () => 改开票金额(id, 800, "  客户口头减了 50  "))).toEqual({ ok: true, 变了: true });
      const 行 = await 列(id);
      expect(行).toMatchObject({ 可开票金额: 800, 已手改: true, 合同金额: 1000, 居间费: 100 });
      const 痕 = await 手改日志(id);
      expect(痕).toHaveLength(1);
      expect(痕[0]).toMatchObject({ userId: 财务.id, userName: 财务.name, entityId: id });
      expect(痕[0].at).toBeInstanceOf(Date);
      expect(JSON.parse(痕[0].detail ?? "{}")).toMatchObject({ 改前: 850, 改后: 800, 原因: "客户口头减了 50", 改前已手改: false, 改后已手改: true, 币种: "CNY" });
      expect(痕[0].summary).toContain("客户口头减了 50");
      await prisma.project.update({ where: { id }, data: { brokerFee: 300 } });
      expect((await 列(id)).可开票金额).toBe(800);
      // 再改一次：改前是上次的手改值
      expect(await 以(财务, () => 改开票金额(id, 700, "再核一次"))).toEqual({ ok: true, 变了: true });
      expect(JSON.parse((await 手改日志(id))[1].detail ?? "{}")).toMatchObject({ 改前: 800, 改后: 700, 改前已手改: true });
      // 同值不重复记
      expect(await 以(财务, () => 改开票金额(id, 700, "没变"))).toEqual({ ok: true, 变了: false });
      expect(await 手改日志(id)).toHaveLength(2);
    });

    it("新值空 = 恢复按公式算，同样要原因、留记录", async () => {
      const id = await 改单();
      await 以(财务, () => 改开票金额(id, 800, "先手改"));
      expect(await 以(财务, () => 改开票金额(id, null, ""))).toMatchObject({ ok: false });
      expect(await 以(财务, () => 改开票金额(id, null, "合同又改了，按公式"))).toEqual({ ok: true, 变了: true });
      expect(await 列(id)).toMatchObject({ 可开票金额: 850, 已手改: false });
      expect(JSON.parse((await 手改日志(id))[1].detail ?? "{}")).toMatchObject({ 改前: 800, 改后: 850, 改后已手改: false });
    });

    it("已标已开票的不让改；勾已开票时把当时的可开票金额（含手改标记）写进操作记录", async () => {
      const id = await 改单();
      expect(await 以(财务, () => 勾开票列表(id, true))).toMatchObject({ ok: true, 变了: true });
      const 勾痕 = (await 日志(id))[0];
      expect(JSON.parse(勾痕.detail ?? "{}")).toMatchObject({ 可开票金额: 850, 已手改: false, 合同金额: 1000, 居间费: 100, 其他费用: 50 });
      expect(勾痕.summary).toContain("可开票金额");
      expect(await 以(财务, () => 改开票金额(id, 700, "已开票后想改"))).toMatchObject({ ok: false, error: expect.stringContaining("已开票") });
      // 取消后改了再勾：记手改值
      await 以(管, () => 勾开票列表(id, false));
      await 以(财务, () => 改开票金额(id, 700, "取消后改"));
      await 以(财务, () => 勾开票列表(id, true));
      const 痕 = await 日志(id);
      expect(JSON.parse(痕[痕.length - 1].detail ?? "{}")).toMatchObject({ 可开票金额: 700, 已手改: true });
    });

    it("销售 / 市场 / 销管一律不能改；没成交的订单改不了；只读管理员里的财务能改", async () => {
      const id = await 改单();
      for (const u of [销售, 销管, 市场]) expect(await 以(u, () => 改开票金额(id, 1, "试试"))).toMatchObject({ ok: false });
      expect(await 以(财务, () => 改开票金额(公海的, 1, "试试"))).toMatchObject({ ok: false });
      expect(await 以(财务, () => 改开票金额(线索的, 1, "试试"))).toMatchObject({ ok: false });
      const 只读财务 = await 造人("rof2", "测试只读财务二", "SALES", "admin");
      开票列表财务.add(只读财务.id);
      await setSetting(可标已开票键, [财务.id, 只读财务.id]);
      invalidateSettingsCache();
      忘掉企业版范围();
      expect(await 以(只读财务, () => 改开票金额(id, 600, "只读财务改"))).toEqual({ ok: true, 变了: true });
      expect((await prisma.project.findUniqueOrThrow({ where: { id } })).invoiceAmountOverride).toBe(600);
      expect(await 手改日志(id)).toHaveLength(1);
    });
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

    it("撤销取消：标记、原来谁何时标的一起还原（过了 30 天也不重新起算）；只能撤自己刚取消的那一次", async () => {
      const 项 = () => prisma.project.findUniqueOrThrow({ where: { id: 看不到的 }, select: { invoiced: true, invoicedById: true, invoicedAt: true } });
      const 走 = (ms = 60_000) => vi.setSystemTime(new Date(Date.now() + ms));
      // 没有取消过：撤销不给
      expect((await 以(财务, () => 勾开票列表(看不到的, true, true))).ok).toBe(false);
      await 以(财务, () => 勾开票列表(看不到的, true));
      const 原 = await 项();
      走((已开票撤回天数 + 1) * 天);
      await 以(管, () => 勾开票列表(看不到的, false));
      走();
      // 别人取消的撤不了；进不了开票列表的照旧 403
      expect((await 以(财务, () => 勾开票列表(看不到的, true, true))).ok).toBe(false);
      expect(await 以(销售, () => 勾开票列表(看不到的, true, true))).toEqual({ ok: false, error: 没权限话 });
      expect((await 项()).invoiced).toBe(false);
      expect(await 以(管, () => 勾开票列表(看不到的, true, true))).toEqual({ ok: true, 变了: true });
      expect(await 项()).toEqual(原);
      const 痕 = await 日志(看不到的);
      expect(痕.map((a) => a.action)).toEqual(["invoice", "invoice-undo", "invoice"]);
      expect(痕[2].summary).toContain("撤销取消已开票标记");
      // 过了时限的取消不再认
      走();
      await 以(管, () => 勾开票列表(看不到的, false));
      走(11 * 60_000);
      expect((await 以(管, () => 勾开票列表(看不到的, true, true))).ok).toBe(false);
      expect((await 项()).invoiced).toBe(false);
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

describe("开票列表关键词搜索（服务端、跨页）", () => {
  it("按客户名、项目名、客户编号命中；空词不过滤；和状态叠加；不放宽范围（公海、线索、丢单搜不出）", async () => {
    const 搜 = async (词?: string, 状态?: string) => {
      const r = await 以(财务, () => 读开票页(财务, { 关键词: 词, 状态 }));
      if (!r.ok) throw new Error("应能进");
      return r;
    };
    expect((await 搜("")).总数).toBe(3);
    expect((await 搜("   ")).总数).toBe(3);
    expect((await 搜()).总数).toBe(3);
    expect((await 搜("客户二")).行.map((x) => x.订单号).sort()).toEqual(["编造订单三", "编造订单二"]);
    expect((await 搜("订单一")).行.map((x) => x.订单号)).toEqual(["编造订单一"]);
    // 客户编号：精确比
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "编造客户一" } });
    await prisma.customer.update({ where: { id: c.id }, data: { customerNo: 777 } });
    expect((await 搜("NO.00777")).行.map((x) => x.订单号)).toEqual(["编造订单一"]);
    expect((await 搜("777")).总数).toBe(1);
    // 范围不放宽：公海的、线索、丢单的名字搜不出
    expect((await 搜("订单四")).总数).toBe(0);
    expect((await 搜("线索五")).总数).toBe(0);
    expect((await 搜("丢单六")).总数).toBe(0);
    // 叠加状态
    expect((await 搜("客户二", "yes")).总数).toBe(0);
    expect((await 搜("客户二", "no")).总数).toBe(2);
  });

  it("客户在公海、项目名是号码型：片段搜不到、整号搜得到、显示仍是打码名；客户在公海但项目名是普通名的照旧按片段搜（不放宽）", async () => {
    const 搜 = async (词: string) => {
      const r = await 以(财务, () => 读开票页(财务, { 关键词: 词 }));
      if (!r.ok) throw new Error("应能进");
      return r;
    };
    const 池客户 = await prisma.customer.create({ data: { name: "编造公海客户", phone: "", salesOwnerId: 财务.id } });
    await prisma.customerPool.create({ data: { customerId: 池客户.id, reason: "手动", at: new Date() } });
    const 造 = (name: string) => prisma.project.create({ data: { name, customerId: 池客户.id, ownerId: 财务.id, creatorId: 财务.id, amount: 5, phase: "订单", node: "合同签订" } });
    await 造("13912345678");
    await 造("编造普通订单七");
    // 片段（前段、中段、末段）搜不到号码型名
    for (const 片 of ["139", "1234", "5678", "9123456"]) expect((await 搜(片)).总数).toBe(0);
    // 整号（含分隔写法）搜得到，显示仍是打码名
    for (const 整 of ["13912345678", "139 1234 5678"]) {
      const r = await 搜(整);
      expect(r.总数).toBe(1);
      expect(r.行[0].订单号).not.toContain("13912345678");
      expect(r.行[0].订单号).toMatch(/\*/);
    }
    // 客户在公海、项目名是普通名：片段照旧能搜到，显示原名
    const 普 = await 搜("普通订单七");
    expect(普.总数).toBe(1);
    expect(普.行[0].订单号).toBe("编造普通订单七");
    // 客户不在公海的号码型名：照旧片段搜得到
    await prisma.project.create({ data: { name: "13700001111", customerId: (await prisma.customer.findFirstOrThrow({ where: { name: "编造客户一" } })).id, ownerId: 财务.id, creatorId: 财务.id, amount: 5, phase: "订单", node: "合同签订" } });
    expect((await 搜("0000")).总数).toBe(1);
  });

  it("跨页命中：每页 10 条以外的订单也搜得到，总数是命中数", async () => {
    const c = await prisma.customer.findFirstOrThrow({ where: { name: "编造客户一" } });
    for (let i = 0; i < 25; i++) await prisma.project.create({ data: { name: `编造批量订单${String(i).padStart(2, "0")}`, customerId: c.id, ownerId: 财务.id, creatorId: 财务.id, amount: 1, phase: "订单", node: "合同签订" } });
    const 页一 = await 以(财务, () => 读开票页(财务, { pageSize: 10 }));
    expect(页一.ok && 页一.行.length).toBe(10);
    const r = await 以(财务, () => 读开票页(财务, { 关键词: "批量订单24", pageSize: 10 }));
    expect(r.ok && r.总数).toBe(1);
    expect(r.ok && r.行[0].订单号).toBe("编造批量订单24");
  });
});
