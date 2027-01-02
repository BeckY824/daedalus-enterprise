/**
 * X³ 查数口径两处：
 *   - T-0955：query_metric 签约金额、query_records 查项目，合计里有「金额待核」的单要写「含待核 N 单」；看不到金额的人不许因这句多知道什么。
 *   - T-0966：问公海有多少客户，客户数和「只有项目在公海」的个数都取公海页那一份，合计 = 公海页总数。
 * 数据全是编的，时刻是注入的。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 统计起算key } from "@/lib/biz-core/stats-start-pure";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 公海页读参, 读公海页筛 } from "../src/lib/enterprise/pool-page-filters";
import { TOOLS } from "@/lib/agent/tools";
import type { ToolContext } from "@/lib/agent/tool-context";
import { resetDb } from "./reset";
import { 北京日期 } from "./helpers/beijing-date";

const 现在 = new Date(1_700_013_600_000);
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const 销售 = "c1222_sale", 上级 = "c1222_mgr", 只读 = "c1222_ro", 市管 = "c1222_mk", 市场 = "c1222_mkt";
const 看得到的 = [["销售", 销售], ["上级", 上级], ["只读管理员", 只读]] as const;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  const 造人 = async (id: string, role: string, bizRole: string, managerId?: string) => {
    await prisma.user.create({ data: { id, name: `编${id}`, email: `${id}@example.invalid`, role, title: "", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole, line: "外贸", ...(managerId ? { managerId } : {}) } });
  };
  await 造人(上级, "SALES", "sales_mgr"); await 造人(销售, "SALES", "sales", 上级);
  await 造人(只读, "ADMIN", "admin");
  await 造人(市管, "SALES", "marketing_mgr"); await 造人(市场, "SALES", "market", 市管);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 跑 = (名: string, args: Record<string, unknown>, 谁: string, 问题 = "", 多: object = {}) => {
  忘掉企业版范围();
  const ctx = { userId: 谁, userName: `编${谁}`, b, recordOffset: 0, proposals: [], 问题, ...多 } as unknown as ToolContext;
  return 以谁的身份(谁, async () => { const r = await TOOLS.find((t) => t.name === 名)!.run(args, ctx); return { summary: r.summary, data: r.data as Record<string, unknown>, 全: r.summary + JSON.stringify(r.data) }; });
};
const 建客户 = (name: string, 多: object = {}) => prisma.customer.create({ data: { name, phone: "", createdAt: 现在, bizLine: "外贸", salesOwnerId: 销售, ...多 } });

describe("T-0955 金额待核", () => {
  const 建单 = async (name: string, 多: object) => {
    const c = await 建客户(`${name}客户`);
    return prisma.project.create({ data: { name, customerId: c.id, ownerId: 销售, creatorId: 市场, phase: "订单", node: "生产备货", currency: "CNY", createdAt: 现在, signDate: 现在, ...多 } as never });
  };
  beforeEach(async () => {
    await 建单("编待核", { amount: 5000, amountPending: true });
    await 建单("编已核", { amount: 1000 });
    await 建单("编异常待核", { amount: 9, amountPending: true, result: "异常状态", closedAt: 现在 });
  });

  it.each(看得到的)("%s：签约金额、查项目都写含待核 1 单（异常的不算），金额照旧", async (_名, 谁) => {
    const r = await 跑("query_metric", { metric: "contract_amount", listParts: true }, 谁);
    expect((r.data.rows as { value: number }[])[0].value).toBe(6000);
    expect(r.summary).toContain("含待核 1 单");
    expect(r.data.金额待核说明).toContain("含待核 1 单");
    expect((r.data.组成 as Record<string, unknown>[]).filter((x) => x.金额待核).map((x) => x.项目)).toEqual(["编待核"]);
    const 表 = await 跑("query_records", { 表: "项目" }, 谁);
    expect(表.data.订单金额合计).toEqual({ CNY: 6000 });
    expect(表.data.订单金额合计说明).toContain("含待核 1 单");
  });

  it("看不到金额的（市场管理）：两个工具都不提待核", async () => {
    const r = await 跑("query_metric", { metric: "contract_amount", listParts: true }, 市管);
    expect(r.data.金额看不到的说明).toBeTruthy();
    expect(r.全).not.toMatch(/待核 \d|金额待核/);
    expect((await 跑("query_metric", { metric: "contract_count", listParts: true }, 市管)).全).not.toMatch(/待核 \d|金额待核/);
    const 表 = await 跑("query_records", { 表: "项目" }, 市管);
    expect(表.data.总数).toBe(3);
    expect(表.全).not.toMatch(/待核 \d|金额待核/);
  });

  it("没有待核的、只问单数的不写", async () => {
    expect((await 跑("query_metric", { metric: "contract_count", listParts: true }, 销售)).全).not.toMatch(/待核 \d|金额待核/);
    await prisma.project.updateMany({ data: { amountPending: false } });
    expect((await 跑("query_metric", { metric: "contract_amount", listParts: true }, 销售)).全).not.toMatch(/待核 \d|金额待核/);
  });
});

describe("T-0966 公海有多少客户", () => {
  const 问 = "公海有多少客户";
  const 页数 = (谁: string) => { 忘掉企业版范围(); return 以谁的身份(谁, () => { const { 筛选, 名单 } = 公海页读参(读公海页筛({}), false); return 读公海页({ id: 谁, name: "", role: 谁 === 只读 ? "ADMIN" : "SALES" }, 筛选, 1, 20, 名单); }); };
  const 句 = "另有 1 个只有项目在公海的，合计 4，和公海页一致";
  let 项目id = "";
  beforeEach(async () => {
    for (const n of ["甲", "乙", "丙"]) await 建客户(`编公海${n}`, { pool: { create: { userId: 销售, reason: "" } } });
    const c = await 建客户("编归同事");
    项目id = (await prisma.project.create({ data: { name: "编公海项目", customerId: c.id, ownerId: 销售, creatorId: 销售, phase: "线索", node: "潜客培育", pooledAt: 现在 } })).id;
  });

  it.each(看得到的)("%s：三个工具都是客户 3 位、另有 1 个只有项目的，合计 = 公海页总数", async (_名, 谁) => {
    const 页 = await 页数(谁);
    expect([页.总数, 页.分项]).toEqual([4, { 客户: 3, 项目: 1 }]);
    const 找 = await 跑("search_customers", { scope: "pool" }, 谁, 问);
    expect(找.data.total).toBe(3);
    expect(找.summary).toContain(句);
    const 数 = await 跑("query_metric", { metric: "customers_count" }, 谁, 问);
    expect((数.data.按归属 as Record<string, number>).公海).toBe(3);
    expect(数.data.客户口径).toContain(句);
    const 表 = await 跑("query_records", { 表: "公海", 只计数: true }, 谁, 问);
    expect(表.data.总数).toBe(3);
    expect(表.summary).toContain(句);
    const 本页 = await 跑("search_customers", {}, 谁, 问, { 页面: "公海", 公海筛选: {} });
    expect(本页.data.total).toBe(4);
    expect(本页.summary).toContain("客户 3 位；" + 句);
  });

  it("只有项目在公海的 0 个：不写这句", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: null } });
    for (const [名, args] of [["search_customers", { scope: "pool" }], ["query_metric", { metric: "customers_count" }], ["query_records", { 表: "公海", 只计数: true }]] as const)
      expect((await 跑(名, args, 销售, 问)).全).not.toContain("只有项目在公海");
  });

  it("带了别的条件：不写合计和公海页一致", async () => {
    expect((await 跑("search_customers", { scope: "pool", query: "编公海甲" }, 销售, 问)).全).not.toContain("和公海页一致");
    expect((await 跑("query_metric", { metric: "customers_count", from: "2023-11-01" }, 销售, 问)).全).not.toContain("和公海页一致");
  });

  it("公海里一位客户都没有、只有项目：答 0 位，也说另有几个", async () => {
    await prisma.customerPool.deleteMany();
    const r = await 跑("search_customers", { scope: "pool" }, 销售, 问);
    expect(r.data.total).toBe(0);
    expect(r.data.本人零位).toContain("另有 1 个只有项目在公海的，合计 1，和公海页一致");
  });

  it("设了数据核算起始时间：公海页不截，这里也不截、不说只算起算日以后的", async () => {
    await prisma.customer.updateMany({ where: { pool: { isNot: null } }, data: { createdAt: new Date(现在.getTime() - 90 * 86_400_000) } });
    await setSetting(统计起算key, 北京日期(-30));
    invalidateSettingsCache();
    const r = await 跑("search_customers", { scope: "pool" }, 销售, 问);
    expect(r.data.total).toBe((await 页数(销售)).分项.客户);
    expect(r.data.起算说明).toBeUndefined();
    const 数 = await 跑("query_metric", { metric: "customers_count" }, 销售, 问);
    expect((数.data.按归属 as Record<string, number>).公海).toBe(3);
    expect(数.summary).toContain("公海按公海页是 3 位，不按核算起始日截");
  });
});
