/**
 * 金额第二刀 D + F（1214A）：去掉「已开票」勾选、居间费 / 其他费用收起。
 * 能力开关 invoice-by-amount（默认关）：关着和改前一字不差；开着已开票读「已开票金额 > 0」，居间费跟「财务管理」，其他费用去掉。
 * 测试数据都是编的；不依赖真实今天。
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
import { 读开票页 } from "@/packs/finance/lib/invoice-list";
import { 勾开票列表 } from "@/packs/finance/ui/invoicing/actions";
import { 可开票金额 } from "@/lib/project/invoice-amount";
import { 已开票了, 原勾没填金额, 开票按金额开着, 开票状态of, 费用口径of } from "@/packs/finance/lib/invoiced-state";
import { 编译 } from "@/lib/agent/query";
import { 阶段和钱拦 } from "@/lib/enterprise/project-merge";
import { 查询表 } from "@/lib/agent/query";

describe("纯函数：已开票了 / 原勾没填金额 / 开票状态of", () => {
  it("关着读旧勾选，开着读已开票金额 > 0", () => {
    expect(已开票了({ invoiced: true, invoicedAmount: null }, false)).toBe(true);
    expect(已开票了({ invoiced: false, invoicedAmount: 5 }, false)).toBe(false);
    expect(已开票了({ invoiced: true, invoicedAmount: null }, true)).toBe(false);
    expect(已开票了({ invoiced: true, invoicedAmount: 0 }, true)).toBe(false);
    expect(已开票了({ invoiced: false, invoicedAmount: 0.01 }, true)).toBe(true);
  });
  it("原勾没填金额：只在开着、勾过、金额空或 0 时成立", () => {
    expect(原勾没填金额({ invoiced: true, invoicedAmount: null }, true)).toBe(true);
    expect(原勾没填金额({ invoiced: true, invoicedAmount: 0 }, true)).toBe(true);
    expect(原勾没填金额({ invoiced: true, invoicedAmount: 3 }, true)).toBe(false);
    expect(原勾没填金额({ invoiced: false, invoicedAmount: null }, true)).toBe(false);
    expect(原勾没填金额({ invoiced: true, invoicedAmount: null }, false)).toBe(false);
  });
  it("未开 / 部分 / 已开满 / 币种不同", () => {
    expect(开票状态of(null, 100, "CNY", "CNY")).toBe("none");
    expect(开票状态of(0, 100, "CNY", "CNY")).toBe("none");
    expect(开票状态of(40, 100, "CNY", "CNY")).toBe("partial");
    expect(开票状态of(100, 100, "CNY", "CNY")).toBe("full");
    expect(开票状态of(120, 100, "CNY", "CNY")).toBe("full");
    expect(开票状态of(40, 100, "USD", "CNY")).toBe("currency");
    expect(开票状态of(40, null, "CNY", "CNY")).toBe("partial");
  });
  it("可开票金额：不传口径 = 都扣（和改前一分不差）；传全 true 同；居间费 false 不扣居间费；其他费用 false 不扣其他费用", () => {
    const 底 = { contractAmount: 1000, brokerFee: 100, otherFee: 30, invoiceAmountOverride: null };
    expect(可开票金额(底).值).toBe(870);
    expect(可开票金额(底, { 居间费: true, 其他费用: true }).值).toBe(870);
    expect(可开票金额(底, { 居间费: false, 其他费用: true }).值).toBe(970);
    expect(可开票金额(底, { 居间费: true, 其他费用: false }).值).toBe(900);
    expect(可开票金额(底, { 居间费: false, 其他费用: false }).值).toBe(1000);
    expect(可开票金额({ ...底, invoiceAmountOverride: 5 }, { 居间费: false, 其他费用: false })).toEqual({ 值: 5, 手改: true });
  });
});

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, name: string, role: string, bizRole: string, deptId: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null, deptId } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
// 去勾选随「财务管理」（金额第二刀 M）：开去勾选时顺手开财务管理，要测财务管理关的另行 开关("finance-mgmt", false)
const 开关 = async (键: "invoice-by-amount" | "finance-mgmt" | "finance-proof", 值: boolean | undefined) => { await 写能力开关(键, 值); if (键 === "invoice-by-amount" && 值 === true) await 写能力开关("finance-mgmt", true); invalidateSettingsCache(); };

const 原开票财务 = [...开票列表财务];
let 财务: 人;
let 甲: string, 乙: string, 丙: string, 丁: string, 戊: string;
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 财务中心 = await prisma.entDept.create({ data: { name: "编造财务中心" } });
  财务 = await 造人("fin", "测试财务乙", "SALES", "sales", 财务中心.id);
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 财务.id } });
  const 造 = async (name: string, data: Record<string, unknown>) => (await prisma.project.create({ data: { name, customerId: c.id, ownerId: 财务.id, creatorId: 财务.id, amount: 10, phase: "订单", node: "合同签订", currency: "CNY", contractCurrency: "CNY", contractAmount: 1000, ...data } as never })).id;
  // 甲：没开；乙：部分（400 / 可开票）；丙：开满；丁：旧勾过、没填金额；戊：有居间费 100、其他费用 30
  甲 = await 造("编造订单甲", {});
  乙 = await 造("编造订单乙", { invoicedAmount: 400 });
  丙 = await 造("编造订单丙", { invoicedAmount: 1000 });
  丁 = await 造("编造订单丁", { invoiced: true });
  戊 = await 造("编造订单戊", { brokerFee: 100, otherFee: 30 });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => {
  开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id);
  await 开关("invoice-by-amount", undefined); await 开关("finance-mgmt", undefined);
  vi.unstubAllEnvs(); invalidateSettingsCache();
});
const 读 = async (状态?: string) => { const r = await 以(财务, () => 读开票页(财务, { 状态, pageSize: 100 })); if (!r.ok) throw new Error("应该放行"); return r; };
const 行of = (r: Awaited<ReturnType<typeof 读>>, 名: string) => r.行.find((x) => x.订单号 === 名)!;

describe("开关关着：和改前一字不差", () => {
  it("已开票读旧勾选；整页和每行没有新键；筛选只认 yes / no；勾选照常能用", async () => {
    const r = await 读();
    expect(Object.keys(r).sort()).toEqual(["ok", "总数", "能勾", "行", "页", "每页"].sort());
    expect(行of(r, "编造订单丁").已开票).toBe(true);
    expect(行of(r, "编造订单乙").已开票).toBe(false);
    expect(行of(r, "编造订单丁")).not.toHaveProperty("原勾没填金额");
    expect(行of(r, "编造订单丁")).not.toHaveProperty("开票态");
    expect((await 读("yes")).行.map((x) => x.订单号)).toEqual(["编造订单丁"]);
    expect((await 读("partial")).总数).toBe(5);
    expect(行of(r, "编造订单戊")).toMatchObject({ 可开票金额: 870, 居间费: 100, 其他费用: 30 });
    const 勾 = await 以(财务, () => 勾开票列表(甲, true));
    expect(勾.ok).toBe(true);
  });
});

describe("开关开着：已开票读已开票金额", () => {
  beforeEach(async () => { await 开关("invoice-by-amount", true); });
  it("状态、筛选四档、旧勾没填金额标出来", async () => {
    const r = await 读();
    expect(r.去勾选).toBe(true);
    expect(行of(r, "编造订单乙")).toMatchObject({ 已开票: true, 开票态: "partial" });
    expect(行of(r, "编造订单丙")).toMatchObject({ 已开票: true, 开票态: "full" });
    expect(行of(r, "编造订单甲")).toMatchObject({ 已开票: false, 开票态: "none" });
    expect(行of(r, "编造订单丁")).toMatchObject({ 已开票: false, 开票态: "none", 原勾没填金额: true });
    expect((await 读("none")).行.map((x) => x.订单号).sort()).toEqual(["编造订单丁", "编造订单戊", "编造订单甲"]);
    expect((await 读("partial")).行.map((x) => x.订单号)).toEqual(["编造订单乙"]);
    expect((await 读("full")).行.map((x) => x.订单号)).toEqual(["编造订单丙"]);
    expect((await 读("currency")).总数).toBe(0);
    expect((await 读("yes")).总数).toBe(2);
    expect((await 读("no")).总数).toBe(3);
  });
  it("不再能勾 / 取消", async () => {
    const 勾 = await 以(财务, () => 勾开票列表(甲, true));
    expect(勾.ok).toBe(false);
    expect((await prisma.project.findUnique({ where: { id: 甲 } }))?.invoiced).toBe(false);
  });
  it("项目合并拦截读已开票金额：有金额拦、只有旧勾不拦", () => {
    const 钱 = { 回款: 0, 提成: 0 };
    const 拦 = (p: { invoiced: boolean; invoicedAmount: number | null }) => 阶段和钱拦({ name: "编造", phase: "线索", ...p }, "留下", 钱).some((x) => x.includes("已开票"));
    expect(拦({ invoiced: false, invoicedAmount: 5 })).toBe(true);
    expect(拦({ invoiced: true, invoicedAmount: null })).toBe(false);
  });
  it("AI 查询项目表：没有「已开票」勾选和勾选时间，有已开票金额；其他费用去掉", () => {
    const 字 = 查询表("项目").字段;
    expect(字).not.toHaveProperty("已开票");
    expect(字).not.toHaveProperty("开票勾选时间");
    expect(字).not.toHaveProperty("其他费用");
    expect(字.已开票金额?.列).toBe("invoicedAmount");
  });
  it("AI 问已开票金额等于 0：和开票页同一把尺，没填的算 0、录过有效发票而没填手填格的不算", async () => {
    const 数 = (值: number) => prisma.project.count({ where: 编译({ 表: "项目", 条件: [{ 字段: "已开票金额", 运算: "等于", 值 }] } as never).where });
    const 空与零 = await prisma.project.count({ where: { OR: [{ invoicedAmount: null }, { invoicedAmount: 0 }] } });
    expect(await prisma.project.count({ where: { invoicedAmount: null } })).toBeGreaterThan(0);
    expect(await 数(0)).toBe(空与零);
    expect(await 数(999_999)).toBe(0);
    await 开关("finance-proof", true);
    const 空格 = await prisma.project.findFirstOrThrow({ where: { invoicedAmount: null }, select: { id: true } });
    const 前 = await 数(0);
    const 票 = await prisma.entProjectInvoice.create({ data: { projectId: 空格.id, invoiceNo: "BZ-0001", amount: 500, currency: "CNY", createdById: mocks.user.id } as never });
    expect(await 数(0), "录过有效发票就是开过了").toBe(前 - 1);
    await prisma.entProjectInvoice.delete({ where: { id: 票.id } });
  });
  it("居间费 / 其他费用：财务管理关着去勾选不生效（照旧都显示都扣）；开着居间费照扣、其他费用去掉", async () => {
    await 开关("invoice-by-amount", true);
    await 开关("finance-mgmt", false);
    expect(开票按金额开着(), "财务管理关着，已开票金额没有录入口，去勾选不生效").toBe(false);
    expect(费用口径of()).toEqual({ 居间费: true, 其他费用: true });
    const 关 = await 读();
    expect(行of(关, "编造订单戊")).toMatchObject({ 可开票金额: 870 });
    expect(关.去勾选).toBeUndefined();
    await 开关("finance-mgmt", true);
    expect(费用口径of()).toEqual({ 居间费: true, 其他费用: false });
    const 开 = await 读();
    expect(行of(开, "编造订单戊")).toMatchObject({ 可开票金额: 900, 居间费: 100, 其他费用: null });
    // 库里已有的数不删
    expect((await prisma.project.findUnique({ where: { id: 戊 } }))).toMatchObject({ brokerFee: 100, otherFee: 30 });
  });
  it("对拍：财务管理开着、其他费用为空时，可开票金额和开关关着时逐行一样", async () => {
    await prisma.project.update({ where: { id: 戊 }, data: { otherFee: null } });
    await 开关("finance-mgmt", true);
    const 开 = await 读();
    await 开关("invoice-by-amount", false);
    const 关 = await 读();
    expect(开.行.map((x) => [x.订单号, x.可开票金额])).toEqual(关.行.map((x) => [x.订单号, x.可开票金额]));
  });
});
