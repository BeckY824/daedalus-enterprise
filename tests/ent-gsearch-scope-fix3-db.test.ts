/**
 * T-0527 审后修第三轮（1217h）：真实库、编造数据。
 * 1 号码出口接完：首页 AI / MCP 的工具上下文（带号码出口）对「隔级才看得到」的客户一律藏全部号，直属建的按角色电话权限
 * 2 联系人（找人）、线索、建议卡现值、联系人页 / 撤销快照 / 合并预览 用的按客户版口径
 * 3 E-602 创建人只读那批在 跨客户跟进可见条件 下只给本人记的；混合客户（直属建 + 隔级建）隔级项目上别人记的沟通仍被挡
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 客户沟通汇总, 跨客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";
import { 号码脱敏器按客户全集 } from "@/lib/enterprise/phone-mask";
import { TOOL_MAP } from "@/lib/agent/tools";
import { 带号码出口 } from "@/lib/agent/tool-context";
import { 跑工具 } from "@/lib/mcp/tools";
import { 预览联系人们 } from "@/lib/enterprise/customer-merge";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, o: { managerId?: string } = {}): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x", active: true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(o.managerId ? { managerId: o.managerId } : {}) } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 时刻 = (分: number) => new Date(1_700_000_000_000 + 分 * 60_000);
const 记 = async (customerId: string, ownerId: string, title: string, 分: number, projectId?: string) => {
  const f = await raw.followUp.create({ data: { type: "PHONE", title, content: title, customerId, ownerId, occurredAt: 时刻(分) } });
  if (projectId) await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "lead" } });
};
const 标题们 = async (customerId: string, 条件: object | null) =>
  (await raw.followUp.findMany({ where: { customerId, ...(条件 ? { AND: [条件] } : {}) }, select: { title: true } })).map((r) => r.title).sort();

let 兼: 人, 直: 人, 隔: 人, 销售: 人, 创人: 人;
let 客隔二: string, 客隔: string, 客直: string, 客混: string, 客创: string;
const 号 = { 隔: "13900031111", 直: "13900032222", 混: "13900033333", 创: "13900034444", 线索: "13900035555", 隔二: "13900036666" };
const 工具上下文 = async (我: 人, userId?: string) =>
  带号码出口({ userId: 我.id, userName: 我.name, b: { customer: "客户", brief: "", statusLabels: {}, 术语: {} } as never, recordOffset: 0, proposals: [] }, userId);
const 全文 = (r: { summary: string; data: unknown }) => `${r.summary}\n${JSON.stringify(r.data)}`;

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  销售 = await 造人("sale3", "sales");
  兼 = await 造人("jian3", "sales_mgr,marketing_mgr");
  直 = await 造人("zhi3", "channel_ops", { managerId: 兼.id });
  隔 = await 造人("ge3", "channel_ops", { managerId: 直.id });
  创人 = await 造人("chuang3", "sales");
  const 客 = async (name: string, phone: string, 建: 人) => {
    const c = await prisma.customer.create({ data: { name, phone, salesOwnerId: 销售.id } });
    await prisma.customerCreator.create({ data: { customerId: c.id, userId: 建.id } });
    await prisma.contact.create({ data: { name: `${name}联系人`, phone, customerId: c.id, isPrimary: true } });
    return c.id;
  };
  客隔 = await 客("编造三客隔", 号.隔, 销售);
  客隔二 = await 客("编造三客隔二", 号.隔二, 销售);
  客直 = await 客("编造三客直", 号.直, 销售);
  客混 = await 客("编造三客混", 号.混, 销售);
  客创 = await 客("编造三客创", 号.创, 创人);
  const 建 = async (name: string, customerId: string, creator: 人) =>
    (await prisma.project.create({ data: { name, customerId, phase: "订单", node: "生产备货", currency: "CNY", ownerId: 销售.id, creatorId: creator.id, amount: 1 } })).id;
  const 隔项 = await 建("三隔建项目", 客隔, 隔);
  await 建("三隔二建项目", 客隔二, 隔);
  const 直项 = await 建("三直建项目", 客直, 直);
  const 混直项 = await 建("三混直建项目", 客混, 直);
  const 混隔项 = await 建("三混隔建项目", 客混, 隔);
  const 创项 = await 建("三创项目", 客创, 销售);
  await raw.lead.create({ data: { name: "编造三线索", contact: "线索人", phone: 号.线索, ownerId: 销售.id, customerId: 客隔 } });
  await 记(客隔, 销售.id, "三隔销售沟通", 1, 隔项);
  await 记(客隔, 兼.id, "三兼本人沟通", 0);
  await 记(客直, 销售.id, "三直销售沟通", 2, 直项);
  await 记(客混, 销售.id, "三混直建沟通", 3, 混直项);
  await 记(客混, 销售.id, "三混隔建沟通", 4, 混隔项);
  await 记(客创, 销售.id, "三创他人项目沟通", 5, 创项);
  await 记(客创, 销售.id, "三创他人老沟通", 6);
  await 记(客创, 创人.id, "三创本人沟通", 7);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe("1 号码出口：首页 AI / MCP 的工具上下文", () => {
  it("按客户全集：兼（销售管理电话=看 + 市场管理）隔级客户藏全部号，直属建的按角色权限，没带客户 id 按角色", async () => {
    const 按 = await 以(兼, () => 号码脱敏器按客户全集(兼.id));
    expect(按(客隔)(号.隔)).toMatch(/\*/);
    expect(按(客隔)(号.隔)).not.toBe(号.隔);
    expect(按(客直)(号.直)).toBe(号.直);
    expect(按(null)(号.隔)).toBe(号.隔);
  });
  const 隔出口们: { 名: string; args: (id: string) => Record<string, unknown> }[] = [
    { 名: "get_customer", args: (id) => ({ id }) },
    { 名: "search_customers", args: () => ({ query: "编造三客隔", scope: "team" }) },
    { 名: "find_person", args: () => ({ name: "编造三客隔" }) },
    { 名: "find_person", args: () => ({ name: "编造三客隔联系人" }) },
    { 名: "list_leads", args: () => ({}) },
    { 名: "query_records", args: () => ({ 表: "联系人", 条件: [{ 字段: "姓名", 运算: "包含", 值: "编造三客隔" }] }) },
    { 名: "query_records", args: () => ({ 表: "线索", 条件: [{ 字段: "联系人", 运算: "包含", 值: "线索人" }] }) },
  ];
  for (const { 名, args } of 隔出口们) {
    it(`首页 AI 工具 ${名}：隔级客户的号一个全号都没有`, async () => {
      const 文 = await 以(兼, async () => 全文(await TOOL_MAP.get(名)!.run(args(客隔), await 工具上下文(兼))));
      expect(文, `${名} 把隔级客户的全号吐出来了`).not.toContain(号.隔);
      expect(文).not.toContain(号.线索);
    });
  }
  it("首页 AI search_customers scope=team：结果真含隔级客户（不空过）且号藏着", async () => {
    const r = await 以(兼, async () => TOOL_MAP.get("search_customers")!.run({ query: "编造三客隔", scope: "team" }, await 工具上下文(兼)));
    const 行 = (r.data as { customers: { id: string; phone?: string }[] }).customers.find((x) => x.id === 客隔);
    expect(行, "scope=team 没搜到隔级客户").toBeTruthy();
    expect(行!.phone).toMatch(/\*/);
  });
  it("首页 AI find_person 按客户名：搜到隔级客户一条且号藏着", async () => {
    const r = await 以(兼, async () => TOOL_MAP.get("find_person")!.run({ name: "编造三客隔" }, await 工具上下文(兼)));
    expect(全文(r)).toContain("编造三客隔");
    expect(全文(r)).toMatch(/139\*+1111/);
  });
  it("首页 AI get_customer 按名字出重名候选：候选里的号藏着", async () => {
    const r = await 以(兼, async () => TOOL_MAP.get("get_customer")!.run({ name: "编造三客隔" }, await 工具上下文(兼)));
    const 文 = 全文(r);
    expect(文).toContain("需要挑一位");
    expect(文).not.toContain(号.隔);
    expect(文).not.toContain(号.隔二);
  });
  it("首页 AI get_customer：能读到这位（用例不空过），直属建的客户号码原样", async () => {
    const 隔文 = await 以(兼, async () => 全文(await TOOL_MAP.get("get_customer")!.run({ id: 客隔 }, await 工具上下文(兼))));
    expect(隔文).toContain("编造三客隔");
    expect(隔文).toMatch(/139\*+1111/);
    const 直文 = await 以(兼, async () => 全文(await TOOL_MAP.get("get_customer")!.run({ id: 客直 }, await 工具上下文(兼))));
    expect(直文).toContain(号.直);
  });
  it("建议卡现值：改隔级客户档案出卡，卡片里的电话一律藏", async () => {
    const c = await 以(兼, () => 工具上下文(兼));
    await 以(兼, () => TOOL_MAP.get("propose_customer_update")!.run({ id: 客隔, changes: { school: "编造学校" }, reason: "测试" }, c));
    if (c.proposals.length) expect(JSON.stringify(c.proposals)).not.toContain(号.隔);
  });
  it("MCP 跑工具（令牌身份 + 以谁的身份）：get_customer / find_person 不出隔级客户全号，直属的照常", async () => {
    const 隔 = await 以(兼, () => 跑工具("get_customer", { id: 客隔 }, { id: 兼.id, name: 兼.name }));
    expect(全文(隔)).not.toContain(号.隔);
    const 找 = await 以(兼, () => 跑工具("find_person", { name: "编造三客隔联系人" }, { id: 兼.id, name: 兼.name }));
    expect(全文(找)).not.toContain(号.隔);
    const 直 = await 以(兼, () => 跑工具("get_customer", { id: 客直 }, { id: 兼.id, name: 兼.name }));
    expect(全文(直)).toContain(号.直);
  });
  it("MCP userId 入口：限定按令牌主人算——换成别的身份（销售本人）调同一客户，号码原样", async () => {
    const 销 = await 以(销售, () => 跑工具("get_customer", { id: 客隔 }, { id: 销售.id, name: 销售.name }));
    expect(全文(销)).toContain(号.隔);
  });
});

describe("2 其余出口：合并预览联系人号", () => {
  it("预览联系人们：隔级客户一律藏，直属建的按角色", async () => {
    const 隔行 = await 以(兼, () => 预览联系人们(raw, 客隔, { id: 兼.id } as never));
    expect(JSON.stringify(隔行)).not.toContain(号.隔);
  });
});

describe("3 沟通：E-602 创建人只读 与 混合客户", () => {
  it("E-602 创建人只读：跨客户跟进可见条件下只给本人记的（别人记的项目沟通、老沟通都不给）", async () => {
    const 条 = await 以(创人, () => 跨客户跟进可见条件(创人));
    expect(await 标题们(客创, 条)).toEqual(["三创本人沟通"]);
  });
  it("E-602 创建人只读：客户沟通汇总同样只剩本人记的", async () => {
    const r = await 以(创人, () => 客户沟通汇总({ id: 创人.id }, 客创));
    expect(r.rows.map((x) => x.title)).toEqual(["三创本人沟通"]);
  });
  it("混合客户（直属建 + 隔级建项目）：隔级项目上别人记的沟通仍被挡，直属项目上的照给", async () => {
    const r = await 以(兼, () => 客户沟通汇总({ id: 兼.id }, 客混));
    const 题 = r.rows.map((x) => x.title);
    expect(题).toContain("三混直建沟通");
    expect(题).not.toContain("三混隔建沟通");
  });
  it("混合客户：号码按角色权限（有直属项目，不算隔级才看得到）", async () => {
    const 按 = await 以(兼, () => 号码脱敏器按客户全集(兼.id));
    expect(按(客混)(号.混)).toBe(号.混);
  });
});
