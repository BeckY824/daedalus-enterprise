/**
 * 金额待核标到四处合计（T-0879，E-658 二）：渠道看板成交额、AI 查项目、数据页按人金额、客户页项目小卡。
 * 合计数不变，只多「含待核 N 单」；看不到金额的人（E-1266 市场管理）既看不到金额，也看不到条数。数据全是编的。
 */
import { describe, it, expect, beforeAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 项目现在, 项目一段 } from "../src/app/(app)/overview/project-stats";
import { 客户页项目列表, 清看不到项目的金额 } from "../src/app/(app)/customers/[id]/project-zone";
import { 读看板底数 } from "@/lib/enterprise/channel-dash-db";
import { 读渠道统计 } from "@/lib/enterprise/channel-stats-db";
import { 算看板, 按主渠道算看板 } from "@/lib/enterprise/channel-dash";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 今 = new Date("2026-12-01T03:00:00Z"); // 注入的时钟：建数据、查数都用它
const 前 = new Date(今.getTime() - 86400000), 后 = new Date(今.getTime() + 86400000);
let 管: 人, 市管: 人, 下: 人, 销售: 人, 渠道id = "", 渠道乙 = "", 客户id = "";
const 造人 = async (key: string, role: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 查项目 = (u: 人, args: Record<string, unknown> = {}) =>
  以(u, () => TOOLS.find((x) => x.name === "list_projects")!.run(args, { userId: u.id, userName: u.name, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] as never[] } as never)) as Promise<{ data: Record<string, unknown> & { 项目: Record<string, unknown>[] } }>;
const 渠道行 = () => [渠道id, 渠道乙].map((id, i) => ({ id, name: `编造|${i}`, attr: null, channelOwnerName: "a", platform: "编造", mainId: null }));

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  管 = await 造人("guan", "ADMIN", "director");
  销售 = await 造人("sale", "SALES", "sales");
  市管 = await 造人("shiguan", "SALES", "marketing_mgr");
  下 = await 造人("xia", "SALES", "market", 市管.id);
  渠道id = (await prisma.channel.create({ data: { name: "编造|0", attr: "公域引流", platform: "抖音", channelOwnerId: 市管.id } })).id;
  渠道乙 = (await prisma.channel.create({ data: { name: "编造|1", attr: "公域引流", platform: "抖音", channelOwnerId: 市管.id } })).id;
  客户id = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 销售.id, channelId: 渠道id } })).id;
  // 全是下级建、销售负责：市场管理看得到项目、看不到金额
  const 建 = (name: string, o: Record<string, unknown>) => prisma.project.create({ data: { name, customerId: 客户id, ownerId: 销售.id, creatorId: 下.id, channelId: 渠道id, currency: "CNY", phase: "订单", node: "生产备货", createdAt: 今, ...o } as never });
  await 建("待核订单", { amount: 5000, amountPending: true });
  await 建("乙渠道待核", { amount: 70, amountPending: true, channelId: 渠道乙 });
  await 建("已核订单", { amount: 1000 });
  await 建("异常待核", { amount: 9, amountPending: true, result: "异常状态", closedAt: 今 });
  await 建("待核商机", { phase: "商机", node: "共识方案", amount: 300, amountPending: true });
  await 建("待核成交", { node: "尾款结算", result: "成功交付", closedAt: 今, amount: 200, amountPending: true });
});

describe("金额待核标到四处合计（T-0879）", () => {
  it("渠道看板成交额：合计照旧，带待核单数；按主渠道并起来是相加；异常单不算", async () => {
    const 底 = await 以(管, () => 读看板底数([渠道id, 渠道乙], 今, { from: 前, to: 后 }, 管));
    for (const 期 of ["全部", "自定义"] as const) {
      const 看 = 算看板(渠道行(), 底[期]!, false);
      expect(看.成交).toEqual([{ 币种: "CNY", 合计: 6270 }]);
      expect(看.成交待核).toBe(3);
    }
    const 主 = 按主渠道算看板(渠道行(), 底, []);
    expect(算看板(主.渠道们, 主.底数.全部, false).成交待核).toBe(3);
  });

  it("数据页按人：在跟的商机 / 订单、这一段交付，各带待核单数，金额不变", async () => {
    const 现 = (await 以(管, () => 项目现在("CNY", undefined, undefined, 管))).按人.find((r) => r.id === 销售.id)!;
    expect(现).toMatchObject({ 商机金额: 300, 订单金额: 6070, 商机待核: 1, 订单待核: 2 });
    const 段 = (await 以(管, () => 项目一段(前, 后, "day", "CNY", undefined, undefined, 管))).按人.find((r) => r.id === 销售.id)!;
    expect(段).toMatchObject({ 交付金额: 200, 交付金额待核: 1 });
  });

  it("AI 查项目：全量、按关键词两条路，合计说明都带「含待核 N 单」；待核的项目各带一句", async () => {
    const 全 = (await 查项目(管, { result: "全部" })).data;
    expect(全.订单金额合计).toEqual({ CNY: 6270 });
    expect(全.订单金额合计说明).toContain("含待核 3 单");
    expect(全.项目.filter((p) => p.金额待核).map((p) => p.名称).sort()).toEqual(["乙渠道待核", "异常待核", "待核商机", "待核成交", "待核订单"].sort());
    const 词 = (await 查项目(管, { keyword: "待核订单" })).data;
    expect(词.订单金额合计说明).toContain("含待核 1 单");
  });

  it("客户页项目小卡：能看的行带待核；看不到金额的行连待核一起清", async () => {
    const 行 = await 以(管, () => 客户页项目列表(管 as never, 客户id));
    const 待 = 行.find((p) => p.name === "待核订单")!;
    expect(待.amountPending).toBe(true);
    expect(清看不到项目的金额(行, new Set())!.some((p) => p.amountPending)).toBe(false);
    expect(清看不到项目的金额(行, new Set([待.id]))!.filter((p) => p.amountPending).map((p) => p.id)).toEqual([待.id]);
  });

  it("看不到金额的人（市场管理）：渠道看板、渠道列表、数据页、AI 都没有待核条数", async () => {
    const 底 = await 以(市管, () => 读看板底数([渠道id, 渠道乙], 今, null, 市管));
    const 看 = 算看板(渠道行(), 底.全部, false);
    expect(看.订单).toBeGreaterThan(0); // 单数看得到，钱和待核看不到
    expect(看.成交).toEqual([]);
    expect(看.成交待核).toBeUndefined();
    const 统 = await 以(市管, () => 读渠道统计([{ id: 渠道id, createdAt: 前, endDate: null }], 今, 市管 as never));
    expect(统[渠道id].累计成交待核).toBeUndefined();
    const 现 = await 以(市管, () => 项目现在("CNY", undefined, undefined, 市管));
    expect(现.待核).toEqual({ 商机: 0, 订单: 0 });
    expect(现.按人.some((r) => r.商机待核 || r.订单待核)).toBe(false);
    const 段 = await 以(市管, () => 项目一段(前, 后, "day", "CNY", undefined, undefined, 市管));
    expect(段.合计.成功交付).toBe(1);
    expect(段.合计.交付金额待核).toBeUndefined();
    expect(段.按人.some((r) => r.交付金额待核)).toBe(false);
    expect(JSON.stringify((await 查项目(市管, { result: "全部" })).data)).not.toMatch(/含待核|金额待核/);
  });
});
