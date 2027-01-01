/** 245 起算日审后修：数和点进去的名单同一个条件；不设时逐字不变。时钟冻结在远期，日期全相对它算 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => state.user, getCurrentUser: async () => state.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 统计起算key } from "@/lib/enterprise/stats-start";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { TOOLS } from "@/lib/agent/tools";
import { 有效沟通of } from "@/packs/board/lib/eff-talk-db";
import { 读组织 } from "@/lib/enterprise/org";
import { 超时自动转理由 } from "@/lib/project-core/timeout";
import { 系统操作人 } from "@/lib/enterprise/scheduled-assign";

const 年 = 2099;
const 今 = new Date(Date.UTC(年, 2, 25, 4, 0, 0));
const 范围外建 = new Date(Date.UTC(年, 2, 15, 4, 0, 0));
const 记 = new Date(Date.UTC(年, 2, 24, 4, 0, 0));
const 起算 = `${年}-03-10`;
const 工具 = (n: string) => TOOLS.find((x) => x.name === n)!;
const ctx = () => ({ userId: state.user.id, userName: "QA", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] });
const 设 = async (v: string) => { await setSetting(统计起算key, v); invalidateSettingsCache(); 忘掉企业版范围(); };
let 老板 = "";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(今);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 老板, bizRole: "director" } });
  state.user = { id: 老板, name: "老板", email: "boss", role: "ADMIN", title: "", avatar: null };
  // 建档日在起算日之后、但在「最近 3 天」范围之外；本周导入 / 新建留痕落在范围内
  const c = await prisma.customer.create({ data: { name: "客户新", phone: "13900000012", salesOwnerId: 老板, createdAt: 范围外建 } });
  // 起算日以前建档的另一位（建档在 03-05）
  const 旧 = await prisma.customer.create({ data: { name: "客户旧", phone: "13900000011", salesOwnerId: 老板, createdAt: new Date(Date.UTC(年, 2, 5, 4, 0, 0)) } });
  for (const [cu, 字] of [[c, "预算新"], [旧, "预算旧"]] as const) {
    await prisma.followUp.create({ data: { customerId: cu.id, ownerId: 老板, type: "PHONE", title: "", content: 字, status: "已完成", occurredAt: 记 } });
    await prisma.followPlan.create({ data: { customerId: cu.id, ownerId: 老板, subject: "回访", plannedAt: 记, done: true, doneAt: 记 } });
  }
  await prisma.auditLog.create({ data: { userId: 老板, userName: "老板", summary: "建档", action: "create", entity: "Customer", entityId: c.id, at: 记 } as never });
});
afterEach(() => { vi.useRealTimers(); });
afterAll(async () => void (await prisma.$disconnect()));

const 回顾新建 = async () => ((await 工具("my_recap").run({ period: "recent", days: 3 }, ctx())).data as { 新建的客户: unknown[] }).新建的客户.length;

describe("245-1 my_recap 新建几位：起算条件不盖掉时间范围", () => {
  it("建档日在范围外但晚于起算日：不设 / 设前 / 设后都是 0", async () => {
    await 设("");
    expect(await 以谁的身份(老板, 回顾新建)).toBe(0);
    await 设(`${年 - 1}-01-01`);
    expect(await 以谁的身份(老板, 回顾新建)).toBe(0);
    await 设(起算);
    expect(await 以谁的身份(老板, 回顾新建)).toBe(0);
  });
});

describe("245-2 首页 AI 的计数接上起算日", () => {
  const 数 = async () => {
    const 找 = (await 工具("search_customers").run({ scope: "mine", query: "客户" }, ctx())).data as { total: number; 分组: Record<string, number>; customers: unknown[] };
    const 条数 = (await 工具("query_records").run({ 表: "客户", 只计数: true }, ctx())).data as { 总数: number };
    const 组 = (await 工具("query_records").run({ 表: "跟进记录", 分组: "类型" }, ctx())).data as { 分组?: { 条数: number }[] };
    const 搜 = (await 工具("search_followups").run({ keyword: "预算" }, ctx())).data as { 总数: number; 记录: unknown[] };
    const 回 = (await 工具("my_recap").run({ period: "recent", days: 3 }, ctx())).data as { 完成的计划: unknown };
    const 计划数 = Array.isArray(回.完成的计划) ? 回.完成的计划.length : Number(回.完成的计划);
    return { 客户总数: 找.total, 客户行: 找.customers.length, 记录客户数: 条数.总数, 分组合计: (组.分组 ?? []).reduce((a, g) => a + g.条数, 0), 搜总数: 搜.总数, 搜行: 搜.记录.length, 计划数 };
  };
  it("不设 = 两位都在；设在中间 = 只剩起算后建档的，但列出的行不截；设将来 = 0", async () => {
    await 设("");
    expect(await 以谁的身份(老板, 数)).toMatchObject({ 客户总数: 2, 记录客户数: 2, 分组合计: 2, 搜总数: 2, 计划数: 2 });
    await 设(起算);
    expect(await 以谁的身份(老板, 数)).toMatchObject({ 客户总数: 1, 客户行: 2, 记录客户数: 1, 分组合计: 1, 搜总数: 1, 搜行: 2, 计划数: 1 });
    await 设(`${年 + 5}-01-01`);
    expect(await 以谁的身份(老板, 数)).toMatchObject({ 客户总数: 0, 记录客户数: 0, 分组合计: 0, 搜总数: 0, 计划数: 0 });
  });
});

describe("245-3 有效沟通「转走」按项目建档日截", () => {
  it("建档在起算日前的项目被超时转走：设了不计，不设计", async () => {
    const 旧 = await prisma.customer.findFirstOrThrow({ where: { name: "客户旧" } });
    const 新 = await prisma.customer.findFirstOrThrow({ where: { name: "客户新" } });
    for (const [c, 建] of [[旧, new Date(Date.UTC(年, 2, 5, 4))], [新, new Date(Date.UTC(年, 2, 20, 4))]] as const) {
      const p = await prisma.project.create({ data: { name: `P${c.name}`, customerId: c.id, creatorId: 老板, ownerId: 老板, phase: "线索", node: "潜客培育", createdAt: 建 } as never });
      await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 系统操作人.id, kind: "transfer", fromOwnerId: 老板, toOwnerId: 老板, toPhase: "线索", toNode: "潜客培育", reason: `x；${超时自动转理由}`, at: 记 } as never });
    }
    const 量 = async () => { const org = await 读组织(); return (await 有效沟通of(undefined, { 周数: 8, org, now: 今 })).合计.转走; };
    await 设("");
    expect(await 以谁的身份(老板, 量)).toBe(2);
    await 设(起算);
    expect(await 以谁的身份(老板, 量)).toBe(1);
  });
});
