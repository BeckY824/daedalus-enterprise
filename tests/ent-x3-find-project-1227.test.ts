/**
 * T-1227 续：按名字找时也比看得到的项目名。样本全编造。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const 挡 = vi.hoisted(() => ({ 开: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/enterprise/pool-line-view", async (orig) => {
  const m = await orig<typeof import("@/lib/enterprise/pool-line-view")>();
  return { ...m, 非别线公海项目条件: async (...a: Parameters<typeof m.非别线公海项目条件>) => (挡.开 ? { name: { not: "别线柏叶" } } : m.非别线公海项目条件(...a)) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京时刻 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { TOOLS } from "@/lib/agent/tools";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

const 人: Record<string, { id: string; name: string }> = {};
const 时 = (d: number) => new Date(北京时刻("2000-01-01 08:00").getTime() + d * 86400000);

async function 造项目(name: string, 客: string, o: { owner?: string; pooled?: boolean } = {}) {
  const owner = 人[o.owner ?? "sales"].id;
  const c = (await prisma.customer.findFirst({ where: { name: 客 } })) ?? (await prisma.customer.create({ data: { name: 客, phone: "", salesOwnerId: owner } }));
  return prisma.project.create({ data: { name, customerId: c.id, ownerId: owner, creatorId: owner, phase: "订单", node: "生产备货", amount: 9876, currency: "CNY", ...(o.pooled ? { pooledAt: 时(0) } : {}) } as never });
}

const 跑 = async (tool: string, who: string, args: Record<string, unknown>) => {
  invalidateSettingsCache(); 忘掉企业版范围();
  const u = 人[who];
  const r = await 以谁的身份(u.id, () => TOOLS.find((t) => t.name === tool)!.run(args, { userId: u.id, userName: u.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never));
  return { d: r.data as Record<string, unknown>, 文: JSON.stringify(r.data) };
};
type 命中 = { 表: string; 条数: number; 记录: Record<string, unknown>[]; 怎么查: string };
const 项目们 = (d: Record<string, unknown>) => ((d.结果 ?? d.这个名字在别的表里 ?? []) as 命中[]).find((h) => h.表 === "项目");

beforeEach(async () => {
  挡.开 = false;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  for (const [k, bizRole, role] of [["sales", "sales", "SALES"], ["other", "sales", "SALES"], ["gm", "director", "ADMIN"], ["fin", "admin", "SALES"]] as const) {
    const u = await prisma.user.create({ data: { email: k, name: `测试${k}`, title: "员", role, password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole } });
    人[k] = { id: u.id, name: u.name };
    if (k === "fin") 开票列表财务.add(u.id);
  }
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("按名字找也比项目名", () => {
  it("销售、总管理、财务：三条路都给出项目和客户，不带金额", async () => {
    await 造项目("青禾线", "编造甲公司");
    for (const who of ["sales", "gm", "fin"]) {
      for (const [tool, args] of [["find_person", { name: "青禾" }], ["find_person", { name: "青禾线项目" }], ["search_customers", { query: "青禾" }], ["get_customer", { name: "青禾" }]] as const) {
        const { d, 文 } = await 跑(tool, who, args);
        expect([who, tool, 项目们(d)?.记录.map((r) => [r.项目, r.客户])]).toEqual([who, tool, [["青禾线", "编造甲公司"]]]);
        expect(文).not.toContain("9876");
      }
    }
  });

  it("看不到的销售：照旧没找到，那句话里列上项目，不露客户名", async () => {
    await 造项目("青禾线", "编造甲公司", { owner: "other" });
    const { d, 文 } = await 跑("find_person", "sales", { name: "青禾" });
    expect(d.找到).toBe(0);
    expect(d.结论).toContain("、项目、联系人");
    expect(文).not.toContain("编造甲");
  });

  it("多个项目逐个列，超过上限说明没列几个；客户命中照旧", async () => {
    for (let i = 1; i <= 7; i++) await 造项目(`松石${i}期`, "编造松石公司");
    const { d } = await 跑("find_person", "gm", { name: "松石" });
    expect((d.结果 as 命中[]).map((h) => [h.表, h.条数])).toEqual([["客户", 1], ["项目", 7]]);
    expect(项目们(d)!.记录).toHaveLength(5);
    expect(项目们(d)!.怎么查).toContain("另有 2 个没列出");
  });

  it("公海项目照给；别线公海项目只给名字，不带客户", async () => {
    await 造项目("公海柏树", "编造乙公司", { owner: "other", pooled: true });
    expect(项目们((await 跑("find_person", "sales", { name: "柏树" })).d)!.记录[0]).toMatchObject({ 项目: "公海柏树", 归属: "公海" });
    await 造项目("别线柏叶", "编造戊公司", { owner: "other", pooled: true });
    挡.开 = true;
    const { d, 文 } = await 跑("find_person", "gm", { name: "柏叶" });
    expect(项目们(d)!.记录.map((r) => r.项目)).toEqual(["别线柏叶"]);
    expect(文).not.toContain("编造戊");
  });

  it("回款只计数 / 分组、没按项目筛时写明是全部项目的；按项目筛了不写", async () => {
    const p = await 造项目("青禾线", "编造甲公司");
    await prisma.entProjectPayment.create({ data: { projectId: p.id, amount: 1, currency: "CNY", paidAt: 时(100), userId: 人.sales.id } as never });
    for (const 形 of [{ 只计数: true }, { 分组: "币种" }]) {
      const 全 = await 跑("query_records", "gm", { 表: "项目回款", ...形 });
      expect(全.d.没按项目筛).toContain("这是全部项目的，没有按项目筛");
      const 筛 = await 跑("query_records", "gm", { 表: "项目回款", ...形, 条件: [{ 字段: "项目名称", 运算: "包含", 值: "青禾" }] });
      expect([筛.d.error, 筛.d.没按项目筛]).toEqual([undefined, undefined]);
    }
  });

  it("线索阶段和订单阶段有同名项目（客户不同）：两个都列", async () => {
    const a = await 造项目("青禾线", "编造甲公司");
    await prisma.project.update({ where: { id: a.id }, data: { phase: "线索", node: "线索验证" } });
    await 造项目("青禾线", "编造乙公司");
    const { 文 } = await 跑("find_person", "gm", { name: "青禾线" });
    expect([文.includes("编造甲公司"), 文.includes("编造乙公司")]).toEqual([true, true]);
  });
});
