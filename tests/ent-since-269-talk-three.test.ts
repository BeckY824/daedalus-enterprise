/**
 * 269-5：沟通数统一口径在三处各造一条：个人回顾（my_recap）、首页 AI 搜沟通（search_followups）、query_records 跟进记录。
 * 老客户（起算日以前建档）在起算日后开的新项目里的沟通算，没挂项目的不算。固定远期年份 + 冻结时钟。
 */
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
import { runQuery } from "@/lib/agent/report-run";

const 年 = 2099;
const 今 = new Date(Date.UTC(年, 2, 25, 4, 0, 0));
const 记 = new Date(Date.UTC(年, 2, 24, 4, 0, 0));
const 工具 = (n: string) => TOOLS.find((x) => x.name === n)!;
const ctx = () => ({ userId: state.user.id, userName: "QA", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] });
let 老板 = "";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(今);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb(); invalidateSettingsCache(); 忘掉企业版范围();
  老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 老板, bizRole: "director" } });
  state.user = { id: 老板, name: "老板", email: "boss", role: "ADMIN", title: "", avatar: null };
  const c = await prisma.customer.create({ data: { name: "老客户", phone: "13900000021", salesOwnerId: 老板, createdAt: new Date(Date.UTC(年, 0, 5, 4)) } });
  const p = await prisma.project.create({ data: { name: "新项目", customerId: c.id, ownerId: 老板, creatorId: 老板, phase: "线索", node: "潜客培育", createdAt: new Date(Date.UTC(年, 2, 12, 4)) } });
  const 记一条 = (内容: string) => prisma.followUp.create({ data: { customerId: c.id, ownerId: 老板, type: "PHONE", title: "沟通", content: 内容, status: "已完成", occurredAt: 记 } });
  await prisma.followUpProject.create({ data: { followUpId: (await 记一条("挂项目预算")).id, projectId: p.id, node: "潜客培育" } });
  await 记一条("没挂项目预算");
  await setSetting(统计起算key, `${年}-03-10`); invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(() => prisma.$disconnect());

describe("沟通数三处同一口径（269-5）：挂项目的算、没挂项目的不算", () => {
  it("个人回顾 my_recap 跟进笔数 = 1", async () => {
    const d = (await 以谁的身份(老板, () => 工具("my_recap").run({ period: "recent", days: 3 }, ctx()))).data as { 跟进笔数: number };
    expect(d.跟进笔数).toBe(1);
  });
  it("首页 AI 搜沟通 search_followups 总数 = 1", async () => {
    const d = (await 以谁的身份(老板, () => 工具("search_followups").run({ keyword: "预算" }, ctx()))).data as { 总数: number };
    expect(d.总数).toBe(1);
  });
  it("query_records 跟进记录分组合计 = 1", async () => {
    const d = (await 以谁的身份(老板, () => 工具("query_records").run({ 表: "跟进记录", 分组: "类型" }, ctx()))).data as { 分组?: { 条数: number }[] };
    expect((d.分组 ?? []).reduce((a, g) => a + g.条数, 0)).toBe(1);
  });
  it("对照：不设起算日三处都是 2", async () => {
    await setSetting(统计起算key, ""); invalidateSettingsCache(); 忘掉企业版范围();
    const 回 = (await 以谁的身份(老板, () => 工具("my_recap").run({ period: "recent", days: 3 }, ctx()))).data as { 跟进笔数: number };
    const 搜 = (await 以谁的身份(老板, () => 工具("search_followups").run({ keyword: "预算" }, ctx()))).data as { 总数: number };
    const 组 = (await 以谁的身份(老板, () => 工具("query_records").run({ 表: "跟进记录", 分组: "类型" }, ctx()))).data as { 分组?: { 条数: number }[] };
    expect([回.跟进笔数, 搜.总数, (组.分组 ?? []).reduce((a, g) => a + g.条数, 0)]).toEqual([2, 2, 2]);
  });
});

describe("报表 followups_count 与三处同口径（274-1）", () => {
  const 数 = async () => (await runQuery({ metric: "followups_count", groupBy: "sales", from: null, to: null }, DEFAULT_BUSINESS)).reduce((a, r) => a + r.value, 0);
  it("设起算日：只数挂项目的 1 条，按销售分组合计也是 1", async () => {
    expect(await 数()).toBe(1);
  });
  it("不设起算日：2 条", async () => {
    await setSetting(统计起算key, ""); invalidateSettingsCache(); 忘掉企业版范围();
    expect(await 数()).toBe(2);
  });
});
