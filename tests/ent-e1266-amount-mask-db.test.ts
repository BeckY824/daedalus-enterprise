/**
 * E-1266 遮金额（审后修）：真实库、真实取数。数据全是编的。
 * 1. 下级建、别人负责的项目超过 900 条：列头合计、首页 AI 合计 / 筛选 / 排序一条不漏（不靠列 id、没有个数上限）；
 * 2. 渠道页底数：市场管理、渠道运营看公海项目 / 下级建别人负责的项目金额清零、单数照算；销售管理对照不变；
 * 3. 首页 AI 删除回款：公海里的、下级建的别人负责的项目不进回款查找；
 * 4. 复盘页「现在」：下级甲负责、下级乙建的不计入甲的金额，个数照算；
 * 5. 下级停用后他建的项目仍遮；
 * 7. 隔级下级停用后，他建的、我圈内的人负责的：列表行仍遮（T-0753）。
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 取渠道底 } from "@/packs/channels/lib/channel-stats-db";
import { 项目现在 } from "@/packs/board/ui/overview/project-stats";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string, active = true, role = "SALES"): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role, password: "x", active } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const ctx = (u: 人) => ({ userId: u.id, userName: u.name, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] as never[] });
const 用 = (name: string) => TOOLS.find((x) => x.name === name)!;

const 遮额 = 123457; // 下级建、别人负责的（901 条，每条）
const 自额 = 654321; // 下级建、下级自己负责的
const 海额 = 222221; // 公海里的
let 总管: 人, 市管: 人, 渠运: 人, 下: 人, 下乙: 人, 销售: 人, 销管: 人, 停用下: 人;
let 渠道: string, 客户: string;
let 海项目: string, 下建销售负责: string, 下乙建下负责: string, 停用下建: string;

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  总管 = await 造人("zong", "director", undefined, true, "ADMIN");
  销管 = await 造人("smgr", "sales_mgr");
  销售 = await 造人("sale", "sales", 销管.id);
  市管 = await 造人("shiguan", "marketing_mgr");
  渠运 = await 造人("quyun", "channel_ops", 市管.id);
  下 = await 造人("xiaji", "market", 市管.id);
  下乙 = await 造人("xiajiyi", "market", 市管.id);
  停用下 = await 造人("xiajioff", "market", 市管.id, false);
  渠道 = (await prisma.channel.create({ data: { name: "编造渠道", attr: "公域引流", platform: "抖音", channelOwnerId: 渠运.id } })).id;
  客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 销售.id, channelId: 渠道 } })).id;
  const 基 = { customerId: 客户, phase: "订单", node: "生产备货", currency: "CNY", channelId: 渠道 };
  // 901 条：下级建、销售负责
  for (let i = 0; i < 901; i += 100) {
    await prisma.project.createMany({
      data: Array.from({ length: Math.min(100, 901 - i) }, (_, k) => ({ ...基, name: `下建销售负责${i + k}`, ownerId: 销售.id, creatorId: 下.id, amount: 遮额 })),
    });
  }
  下建销售负责 = (await prisma.project.findFirst({ where: { name: "下建销售负责0" } }))!.id;
  下乙建下负责 = (await prisma.project.create({ data: { ...基, name: "下乙建下负责", ownerId: 下.id, creatorId: 下乙.id, amount: 自额 + 1 } })).id;
  await prisma.project.create({ data: { ...基, name: "下建下负责", ownerId: 下.id, creatorId: 下.id, amount: 自额 } });
  海项目 = (await prisma.project.create({ data: { ...基, name: "公海项目", ownerId: 销售.id, creatorId: 销售.id, amount: 海额, pooledAt: new Date(0), poolPrevOwnerId: 销售.id } })).id;
  停用下建 = (await prisma.project.create({ data: { ...基, name: "停用下级建", ownerId: 销售.id, creatorId: 停用下.id, amount: 987654 } })).id;
  for (const p of [海项目, 下建销售负责, 下乙建下负责]) await prisma.entProjectPayment.create({ data: { projectId: p, paidAt: new Date(0), currency: "CNY", amount: 4321, userId: 销管.id } });
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("1. 下级建的别人负责的项目超过 900 条也一条不漏", () => {
  it("看板列头合计：只剩下级自己负责的两条（含乙建、下负责那条按下乙的规则也遮），遮掉的数照算", async () => {
    const d = await 以(市管, () => 读项目列表(市管, {}, 公海超时收回, undefined, { 每列: true, 要列表页: false }));
    const 合计 = d.看板合计.reduce((n, g) => n + g.amount, 0);
    const 个数 = d.看板合计.reduce((n, g) => n + g.数, 0);
    // 下建下负责（自己建自己负责）照常；乙建下负责、销售负责的 901 条、公海的、停用下级建的都遮
    expect(合计).toBe(自额);
    expect(个数).toBeGreaterThanOrEqual(901);
  }, 120_000);

  it("首页 AI list_projects：订单金额合计不含这 901 条", async () => {
    const r = await 以(市管, () => 用("list_projects").run({}, ctx(市管)));
    const 合 = (r.data as { 订单金额合计?: Record<string, number> }).订单金额合计 ?? {};
    expect(合.CNY ?? 0).toBe(自额);
    expect(JSON.stringify(r.data)).not.toMatch(/123,?457/);
  }, 120_000);

  it("首页 AI query_records：按金额筛出来是 0 条、按金额排序列不出这些行", async () => {
    const 筛 = await 以(市管, () => 用("query_records").run({ 表: "项目", 条件: [{ 字段: "金额", 运算: "等于", 值: 遮额 }] }, ctx(市管)));
    expect(JSON.stringify(筛.data)).not.toMatch(/下建销售负责/);
    const 排 = await 以(市管, () => 用("query_records").run({ 表: "项目", 排序: { 字段: "金额", 降序: true } }, ctx(市管)));
    expect(JSON.stringify(排.data)).not.toMatch(/123,?457|"amount":123457/);
  }, 120_000);

  it("销售管理对照：看得到的钱不变（负责销售的上级）", async () => {
    const r = await 以(销管, () => 用("list_projects").run({}, ctx(销管)));
    expect(((r.data as { 订单金额合计?: Record<string, number> }).订单金额合计 ?? {}).CNY).toBeGreaterThan(901 * 遮额 - 1);
  }, 120_000);
});

describe("2. 渠道页底数", () => {
  const 钱 = async (u: 人) => {
    const 底 = await 以(u, () => 取渠道底([渠道], u));
    const 行 = new Map(底.行.map((p) => [p.id, p]));
    return { 数: 底.行.length, 行 };
  };
  it("市场管理：公海里的、下级建别人负责的金额清零，单数照算", async () => {
    const { 数, 行 } = await 钱(市管);
    expect(数).toBeGreaterThanOrEqual(902); // 看得到的范围由团队范围定，下面两条是这位一定看得到的
    expect(行.get(海项目)!.amount).toBe(0);
    expect(行.get(下建销售负责)!.amount).toBe(0);
  }, 120_000);
  it("渠道运营：公海里的清零；下级建别人负责的不是它的规则，照常", async () => {
    const { 行 } = await 钱(渠运);
    expect(行.get(海项目)!.amount).toBe(0);
    for (const [id, p] of 行) if (id !== 海项目) expect(p.amount, id).not.toBe(0); // 公海之外的一概不遮
  }, 120_000);
  it("销售管理对照：全部不变", async () => {
    const { 行 } = await 钱(销管);
    expect(行.get(海项目)!.amount).toBe(海额);
    expect(行.get(下建销售负责)!.amount).toBe(遮额);
  }, 120_000);
});

describe("3. 首页 AI 删除回款不露被遮项目的回款", () => {
  it.each([["公海里的", "公海项目"], ["下级建的", "下建销售负责0"]])("市场管理：%s", async (_n, 名) => {
    const r = await 以(市管, () => 用("propose_payment_delete").run({ project: 名, amount: 4321, reason: "编造" }, ctx(市管)));
    expect(JSON.stringify(r)).not.toMatch(/4,?321/);
    expect(JSON.stringify(r.data)).toMatch(/没找到/);
  }, 60_000);
  it("销售管理照常找得到公海之外的回款", async () => {
    const r = await 以(销管, () => 用("propose_payment_delete").run({ project: "下建销售负责0", amount: 4321, reason: "编造" }, ctx(销管)));
    expect(JSON.stringify(r)).toMatch(/4321|4,321/);
  }, 60_000);
});

describe("4. 复盘页「现在」按人金额", () => {
  it("市场管理看：乙建、甲负责的不计入甲的金额，个数照算；总管理对照不变", async () => {
    const 遮 = await 以(市管, () => 项目现在("CNY", undefined, null, 市管));
    const 甲 = 遮.按人.find((r) => r.id === 下.id)!;
    expect(甲.订单).toBeGreaterThanOrEqual(2);
    expect(甲.订单金额).toBe(自额);
    const 无 = await 以(总管, () => 项目现在("CNY", undefined, null, 总管));
    expect(无.按人.find((r) => r.id === 下.id)!.订单金额).toBe(自额 + 1 + 自额);
  }, 120_000);
});

describe("5. 下级停用后他建的仍遮", () => {
  it("停用下级建的、别人负责的：遮；在职下级自己负责的照常", async () => {
    const { 项目金额遮 } = await import("@/lib/project/amount-mask");
    const { 权限组织 } = await import("@/lib/biz-core/org");
    const org = await 以(市管, () => 权限组织());
    expect(项目金额遮(市管, org, { ownerId: 销售.id, creatorId: 停用下.id, pooledAt: null, 已加入: [] })).toBe(true);
    expect(项目金额遮(市管, org, { ownerId: 停用下.id, creatorId: 停用下.id, pooledAt: null, 已加入: [] })).toBe(false);
    expect(项目金额遮(市管, org, { ownerId: 销售.id, creatorId: 销售.id, pooledAt: null, 已加入: [] })).toBe(false);
  }, 120_000);
});

describe("6. 复盘页「已回款 / 待回款」", () => {
  it("市场管理：下级建别人负责的合同和回款不计入；自己负责的照算；总管理对照不变", async () => {
    const 基 = { customerId: 客户, phase: "订单", node: "生产备货", currency: "CNY", channelId: 渠道, contractCurrency: "CNY" };
    await prisma.project.create({ data: { ...基, name: "遮合同", ownerId: 销售.id, creatorId: 下.id, amount: 1, contractAmount: 10000 } });
    const 自 = await prisma.project.create({ data: { ...基, name: "自合同", ownerId: 下.id, creatorId: 下.id, amount: 1, contractAmount: 500 } });
    await prisma.entProjectPayment.create({ data: { projectId: 自.id, paidAt: new Date(0), currency: "CNY", amount: 100, userId: 销管.id } });
    忘掉企业版范围();
    const 遮 = await 以(市管, () => 复盘概况of(undefined, 市管, "CNY"));
    expect(遮.概况.已回款).toBe(100);
    expect(遮.概况.待回款).toBe(400);
    const 无 = await 以(总管, () => 复盘概况of(undefined, 总管, "CNY"));
    expect(无.概况.已回款).toBe(4321 * 2 + 100);
    expect(无.概况.待回款).toBe(10000 + 400);
  }, 120_000);
});

describe("7. 隔级下级停用后他建的、圈内别人负责的仍遮（T-0753）", () => {
  it("项目列表：市场管理打得开这条，金额遮；总管理对照看得到金额", async () => {
    const 隔停 = await 造人("gejioff", "market", 下.id, false);
    const p = await prisma.project.create({ data: { customerId: 客户, phase: "订单", node: "生产备货", currency: "CNY", name: "隔级停用建下级负责", ownerId: 下.id, creatorId: 隔停.id, amount: 98765 } });
    const 行of = async (u: 人) => (await 以(u, () => 读项目列表(u, { q: "隔级停用建下级负责" } as never, 公海超时收回))).行.find((r) => r.id === p.id);
    const 市 = await 行of(市管);
    expect(市, "市场管理列表里有这条").toBeTruthy();
    expect(市!.金额遮).toBe(true);
    expect(JSON.stringify(市)).not.toContain("98765");
    expect(JSON.stringify(await 行of(总管))).toContain("98765");
    // 列头合计 / 列表共用的名单也带上他（下级记号）
    const { 新增金额遮名单, 展开金额遮 } = await import("@/lib/project/amount-mask");
    expect((await 以(市管, async () => 展开金额遮(await 新增金额遮名单(市管), [p.id]))).has(p.id)).toBe(true);
  }, 120_000);
});
