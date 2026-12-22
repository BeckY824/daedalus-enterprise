/**
 * T-0756 X³ 查提成：看得到提成、但还没固定（或不在系统计提）的项目，要说清卡在哪，不能只回 0 行让模型答「没有提成记录」。
 * 原因的话和确认结算时界面说的是同一份（settle-words.ts 没固定原因）；看不到提成的人一个字都不给。数据是编的，时间用固定基准毫秒。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

const 时 = new Date(1_950_000_000_000);
let 销售: string, 别人: string, 财务: string, 客户: string;
const 造人 = async (key: string, name: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return u.id;
};
const 已确认 = { settleAmount: 200000, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: new Date(0) };
const 建 = (name: string, 补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name, customerId: 客户, ownerId: 销售, creatorId: 销售, phase: "订单", node: "生产备货", amount: 200000, currency: "CNY", ...补 } });
type 说明 = { 说明: string; 按原因: Record<string, number>; 项目: { 项目: string; 原因: string }[]; 没列出?: number };
type 答 = { summary: string; data: { 总数?: number; 结果?: Record<string, unknown>[]; 提成没算出来的项目?: 说明 } };
const 问 = async (谁: string, args: Record<string, unknown> = { 表: "提成" }): Promise<答> => {
  忘掉企业版范围();
  return 以谁的身份(谁, () => TOOLS.find((t) => t.name === "query_records")!.run(args, { userId: 谁, userName: "某人", b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never)) as Promise<答>;
};
const 问项目 = (谁: string, 名: string, 表 = "提成") => 问(谁, { 表, 关联: { 路径: `${表}.项目`, 条件: [{ 字段: "名称", 运算: "包含", 值: 名 }] } });
const 原因 = (r: 答) => Object.fromEntries((r.data.提成没算出来的项目?.项目 ?? []).map((x) => [x.项目, x.原因]));
const 设口径 = async (v: Record<string, unknown>) => { await setSetting("entCommissionRatesByUser", v as never); invalidateSettingsCache(); };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "编销售甲", "sales");
  别人 = await 造人("s2", "编销售乙", "sales");
  财务 = await 造人("f1", "编财务", "admin");
  客户 = (await prisma.customer.create({ data: { name: "编造客户一", phone: "", salesOwnerId: 销售 } })).id;
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", true);
  invalidateSettingsCache();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); });

describe("还没固定的说清卡在哪（销售本人和财务一样）", () => {
  it("结算金额口径没配比例 → 说比例没配，不带底价字样；提成、提成分配两张表都说", async () => {
    await 设口径({ [销售]: { 口径: "结算金额" } });
    await 建("编订单比例", 已确认);
    for (const 谁 of [销售, 财务]) for (const 表 of ["提成", "提成分配"]) {
      const r = await 问项目(谁, "编订单比例", 表);
      expect(原因(r)["编订单比例"], 表).toContain("比例还没配");
      expect(JSON.stringify(r.data)).not.toContain("底价");
      expect(r.summary).toContain("个项目的提成还没算出来");
    }
  });

  it("底价口径没填底价 → 补上底价会自动固定；旧的 0 当没填，表里也不回 0", async () => {
    await 建("编订单空底价", 已确认);
    const 零 = await 建("编订单零底价", 已确认);
    await prisma.entCommission.create({ data: { projectId: 零.id, basePrice: 0 } });
    for (const 谁 of [销售, 财务]) {
      const r = await 问(谁);
      expect(原因(r)["编订单空底价"]).toContain("补上底价那一刻会自动固定");
      expect(原因(r)["编订单零底价"]).toContain("补上底价那一刻会自动固定");
      expect(r.data.结果).toHaveLength(1);
      expect(r.data.结果![0]["底价"]).toBeNull();
    }
  });

  it("结算没确认（没填 / 待确认）→ 结算还没确认；「财务管理」关着没有确认这一步，不说它", async () => {
    await 建("编订单没填结算");
    await 建("编订单待确认", { settleAmount: 100, settleCurrency: "CNY", settleStatus: "待确认" });
    const r = await 问(销售);
    expect(原因(r)["编订单没填结算"]).toContain("结算还没确认");
    expect(原因(r)["编订单待确认"]).toContain("结算还没确认");
    await 写能力开关("finance-mgmt", false);
    expect(原因(await 问(销售))["编订单没填结算"]).not.toContain("结算还没确认");
  });

  it("线下结清 / 待判定 / 异常状态：各说各的（以前整个滤掉只剩 0 行），固定过的也一样", async () => {
    const 线下 = await 建("编订单线下", { ...已确认, commissionOfflineSettledAt: 时 });
    await prisma.entCommission.create({ data: { projectId: 线下.id, basePrice: 1000, fixedAt: 时, fixedTotal: 77 } });
    await 建("编订单待判", { ...已确认, commissionOfflinePendingAt: 时 });
    await 建("编订单异常", { ...已确认, result: "异常状态" });
    const r = await 问(销售);
    expect(r.data.总数).toBe(0);
    expect(原因(r)["编订单线下"]).toContain("线下结清");
    expect(原因(r)["编订单待判"]).toContain("待判定");
    expect(原因(r)["编订单异常"]).toContain("异常状态");
    expect(JSON.stringify(r)).not.toContain("77");
  });

  it("点名问一个还没进订单的项目 → 说还没进订单阶段；没点名时不把商机都列出来", async () => {
    await 建("编商机甲", { phase: "商机", node: "明确需求" });
    expect(原因(await 问项目(销售, "编商机甲"))["编商机甲"]).toContain("还没进订单阶段");
    expect((await 问(销售)).data.提成没算出来的项目).toBeUndefined();
  });
});

describe("不多说", () => {
  it("看不到提成的人问别人的项目：原因一个字不出", async () => {
    await 建("编订单机密", 已确认);
    const r = await 问项目(别人, "编订单机密");
    expect(r.data.总数).toBe(0);
    expect(r.data.提成没算出来的项目).toBeUndefined();
    expect(r.summary).not.toContain("没算出来");
  });

  it("已固定：照旧回数字，不带说明", async () => {
    const p = await 建("编订单已定", 已确认);
    await prisma.entCommission.create({ data: { projectId: p.id, basePrice: 1000, fixedAt: 时, fixedTotal: 8800 } });
    const r = await 问(财务);
    expect(r.data.结果![0]["提成总额"]).toBe(8800);
    expect(r.data.提成没算出来的项目).toBeUndefined();
  });

  it("只说问到的范围：按项目名问只说那一个；提成分配按成员问只说和他有关的", async () => {
    await 建("编订单甲", 已确认);
    await 建("编订单乙", { ...已确认, ownerId: 别人 });
    expect(Object.keys(原因(await 问项目(财务, "编订单甲")))).toEqual(["编订单甲"]);
    const r = await 问(财务, { 表: "提成分配", 条件: [{ 字段: "成员", 运算: "等于", 值: "编销售乙" }] });
    expect(Object.keys(原因(r))).toEqual(["编订单乙"]);
  });

  it("隐藏结算底价开着：说明里没有底价数", async () => {
    await 写能力开关("settle-base-off", true);
    const p = await 建("编订单隐", 已确认);
    await prisma.entCommission.create({ data: { projectId: p.id, basePrice: 123456, basePriceCurrency: "USD" } });
    const r = await 问(销售);
    expect(原因(r)["编订单隐"]).toBeTruthy();
    expect(JSON.stringify(r)).not.toContain("123456");
  });

  it("条数有上限：20 个全列；21 个列 20 个、写明还有 1 个没列，按原因的计数是全的", async () => {
    for (let i = 0; i < 20; i++) await 建(`编订单${i}`, 已确认);
    let s = (await 问(销售, { 表: "提成", 只计数: true })).data.提成没算出来的项目!;
    expect(s.项目).toHaveLength(20);
    expect(s.没列出).toBeUndefined();
    await 建("编订单末", 已确认);
    s = (await 问(销售)).data.提成没算出来的项目!;
    expect(s.项目).toHaveLength(20);
    expect(s.没列出).toBe(1);
    expect(Object.values(s.按原因).reduce((a, b) => a + b, 0)).toBe(21);
  });
});
