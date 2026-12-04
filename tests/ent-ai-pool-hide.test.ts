/**
 * E-679 阶段 4：首页 AI 查公海（search_customers scope=pool、query_records 公海表）默认同公海页隐藏历史导入客户，
 * 回答带「不含已隐藏的 N 位」，hist=true 全列；带关键词也一样默认不含（E-829）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 人 = { id: string; name: string };
let 总管: 人, 经理: 人, 乙: 人, 丙: 人;
const id: Record<string, string> = {};

async function 造人(email: string, name: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  return { id: u.id, name: u.name };
}
let 序 = 0;
async function 客户(name: string, ownerId: string, 公海 = false) {
  const c = await prisma.customer.create({ data: { name, phone: `1390000${String(++序).padStart(4, "0")}`, salesOwnerId: ownerId } });
  if (公海) await prisma.customerPool.create({ data: { customerId: c.id } });
  id[name] = c.id;
  return c.id;
}

const 跑 = (工具: string, args: Record<string, unknown>, me: 人, 补: Record<string, unknown> = {}) =>
  以谁的身份(me.id, () =>
    TOOLS.find((t) => t.name === 工具)!.run(args, { userId: me.id, userName: me.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [], ...补 } as never),
  );
type 行 = { id: string; name: string; owner: string; 归属: string };
const 名单 = (r: { data?: unknown }) => ((r.data as { customers: 行[] }).customers ?? []);
const 名字们 = (r: { data?: unknown }) => 名单(r).map((c) => c.name).sort();

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "总管");
  经理 = await 造人("mgr", "经理");
  乙 = await 造人("yi", "乙");
  丙 = await 造人("bing", "丙");
  await prisma.entMember.createMany({
    data: [
      { userId: 总管.id, bizRole: "director" },
      { userId: 经理.id, bizRole: "sales_mgr" },
      { userId: 乙.id, bizRole: "sales", managerId: 经理.id },
      { userId: 丙.id, bizRole: "sales", managerId: 经理.id },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
  // 公海里三位：隐藏（历史导入）、平常、隐藏但补过跟进
  await 客户("公海隐藏", 丙.id, true); await 客户("公海平常", 丙.id, true); await 客户("公海补跟进", 丙.id, true);
  const 标 = new Date("2026-12-10T00:00:00Z"), 前 = new Date("2026-11-14T00:00:00Z");
  for (const [n, 带] of [["公海隐藏", true], ["公海补跟进", true], ["公海平常", false]] as const)
    await raw.project.create({ data: { name: `项目${n}`, customerId: id[n], ownerId: 丙.id, creatorId: 丙.id, pooledAt: 前, historyHideAt: 带 ? 标 : null } });
  await raw.customer.updateMany({ where: { id: { in: [id["公海隐藏"], id["公海补跟进"]] } }, data: { lastFollowAt: 前 } });
  await raw.customer.update({ where: { id: id["公海补跟进"] }, data: { lastFollowAt: new Date("2026-12-12T00:00:00Z") } });
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("首页 AI 查公海默认不含历史导入隐藏的客户（E-679 阶段 4）", () => {
  it("search_customers scope=pool：默认少一位并写已隐藏 1 位；hist=true 全列；带关键词也不含、另报 N", async () => {
    const 默认 = await 跑("search_customers", { scope: "pool", mine: false }, 总管);
    const d = 默认.data as { total: number; 已隐藏历史导入?: number; 已隐藏说明?: string };
    expect(名字们(默认)).not.toContain("公海隐藏");
    expect(名字们(默认)).toEqual(expect.arrayContaining(["公海平常", "公海补跟进"]));
    expect(d.已隐藏历史导入).toBe(1);
    expect(d.已隐藏说明).toContain("不含已隐藏的 1 位");
    expect(默认.summary).toContain("不含已隐藏的 1 位");
    const 全 = await 跑("search_customers", { scope: "pool", hist: true }, 总管);
    expect(名字们(全)).toContain("公海隐藏");
    expect((全.data as { total: number }).total).toBe(d.total + 1);
    expect((全.data as { 已隐藏历史导入?: number }).已隐藏历史导入).toBeUndefined();
    // E-829：带关键词也不含隐藏批，另报 N；hist=true 才搜得到
    const 词 = await 跑("search_customers", { query: "公海隐藏", scope: "pool" }, 总管);
    expect(名字们(词)).toEqual([]);
    expect((词.data as { 已隐藏历史导入?: number }).已隐藏历史导入).toBe(1);
    expect(词.summary).toContain("不含已隐藏的 1 位");
    expect(名字们(await 跑("search_customers", { query: "公海隐藏", scope: "pool", hist: true }, 总管))).toEqual(["公海隐藏"]);
  });

  it("query_records 公海表：计数默认不含、写已隐藏 N 位；hist=true 全数；和 search_customers 同数", async () => {
    const 数 = async (补: Record<string, unknown>) => (await 跑("query_records", { 表: "公海", 条件: [], 只计数: true, ...补 }, 总管)) as { summary: string; data: { 总数: number; 已隐藏说明?: string } };
    const 默认 = await 数({}), 全 = await 数({ hist: true });
    expect(全.data.总数).toBe(默认.data.总数 + 1);
    expect(默认.data.已隐藏说明).toContain("不含已隐藏的 1 位");
    expect(默认.summary).toContain("不含已隐藏的 1 位");
    expect(全.data.已隐藏说明).toBeUndefined();
    expect(默认.data.总数).toBe((await 跑("search_customers", { scope: "pool" }, 总管)).data!["total" as never]);
  });

  it("query_records 公海表带客户名包含条件：同公海页带关键词，默认也不含隐藏批并报 N；hist=true 才含（E-829）", async () => {
    const 查 = async (关联: unknown) => (await 跑("query_records", { 表: "公海", 条件: [], 关联, 只计数: true }, 总管)) as { data: { 总数: number; 已隐藏说明?: string } };
    const 名 = await 查({ 路径: "公海.客户", 条件: [{ 字段: "姓名", 运算: "包含", 值: "公海隐藏" }] });
    expect(名.data.总数).toBe(0);
    expect(名.data.已隐藏说明).toContain("不含已隐藏的 1 位");
    const 全 = (await 跑("query_records", { 表: "公海", 条件: [], 关联: { 路径: "公海.客户", 条件: [{ 字段: "姓名", 运算: "包含", 值: "公海隐藏" }] }, 只计数: true, hist: true }, 总管)) as { data: { 总数: number; 已隐藏说明?: string } };
    expect(全.data.总数).toBe(1);
    expect(全.data.已隐藏说明).toBeUndefined();
  });

  it("库里没有任何标记：不加条件、不写已隐藏", async () => {
    await raw.project.updateMany({ data: { historyHideAt: null } });
    const r = (await 跑("query_records", { 表: "公海", 条件: [], 只计数: true }, 总管)) as { summary: string; data: { 已隐藏说明?: string } };
    expect(r.data.已隐藏说明).toBeUndefined();
    expect(r.summary).not.toContain("已隐藏");
  });
});
