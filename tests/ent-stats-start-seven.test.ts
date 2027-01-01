/**
 * 起算日库里真数用例（236 第 3 条，E-1372）：七组数 + 首页 AI 两个工具，各跑三种设法——
 * 不设 = 和没有这个功能时逐项相等（等于设一个远古日期的结果）；设在中间 = 只剩之后建档的；设将来 = 0。
 * 数据：一份「起算前建档」、一份「起算后建档」的客户 + 项目 + 沟通 + 卡点 + 议题 + 进订单记录。
 * 时钟：整个文件冻结在远期一个固定时刻，日期全相对它推算，不依赖真实今天。
 *
 * 业绩榜 / 排名入口清单（236 第 4 条）：① 数据页按人 / 业绩排行：企业版只用项目 → project-stats.ts（接了 统计起算条件）；overview/data.ts 的 加载复盘 是非项目旧路径，企业版到不了（推断，页面入口 page.tsx:65 先返回）；
 * ② 渠道排名：channel-stats-db / channel-dash-db 接了 统计起算条件 + 投入起算条件读（ent-since-channel-home 钉）；③ 复盘按人（卡点 / 沟通 / 有效沟通 / 议题）：本文件钉；
 * ④ 首页 AI：report-run.ts（业绩按人 contract_amount groupBy sales 本文件钉）、my_recap、list_projects 本文件钉。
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
import { runQuery } from "@/lib/agent/report-run";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 复盘概况of, 卡点分布of } from "@/packs/board/lib/review-extras-db";
import { 复盘沟通of } from "@/packs/board/lib/review-tabs-db";
import { 有效沟通of } from "@/packs/board/lib/eff-talk-db";
import { 复盘主题of } from "@/packs/coach/lib/coach-topic-db";
import { 读组织 } from "@/lib/enterprise/org";
import { TOOLS } from "@/lib/agent/tools";
import { dayjs } from "@/lib/utils";

const 年 = 2099;
/** 冻结的「现在」：起算日之后的一天（北京中午） */
const 今 = new Date(Date.UTC(年, 2, 25, 4, 0, 0));
const 前建 = new Date(Date.UTC(年, 2, 5, 4, 0, 0));
const 后建 = new Date(Date.UTC(年, 2, 20, 4, 0, 0));
const 中间 = `${年}-03-10`;
const 将来 = `${年 + 5}-01-01`;
const 远古 = `${年 - 90}-01-01`;
const 记 = new Date(Date.UTC(年, 2, 24, 4, 0, 0));

const 工具 = (n: string) => TOOLS.find((x) => x.name === n)!;
const ctx = () => ({ userId: state.user.id, userName: "QA", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] });
let 老板 = "";
const 设 = async (v: string) => { await setSetting(统计起算key, v); invalidateSettingsCache(); 忘掉企业版范围(); };

/** 各入口的数（每组一个数），设法不同时逐项比 */
async function 量() {
  const me = { id: 老板, role: "ADMIN" } as never;
  const org = await 读组织();
  const 报 = async (metric: string, groupBy: string | null) => (await runQuery({ metric, groupBy, from: null, to: null } as never, DEFAULT_BUSINESS)).reduce((s, r) => s + Number(r.value), 0);
  const 复 = await 复盘概况of(undefined, me, "CNY", dayjs(今));
  const 回顾 = (await 工具("my_recap").run({ period: "recent", days: 30 }, ctx())).data as Record<string, unknown>;
  const 项目们 = (await 工具("list_projects").run({}, ctx())).data as Record<string, unknown>;
  const 有效 = await 有效沟通of(undefined, { 周数: 8, org, now: 今 });
  return {
    报表线索: await 报("leads_count", null),
    报表签约: await 报("contract_count", null),
    业绩按人: await 报("contract_amount", "sales"),
    复盘在跟: 复.概况.在跟,
    卡点: (await 卡点分布of({ id: 老板, role: "SALES" } as never)).总数,
    沟通: (await 复盘沟通of(undefined, { 段: "all", now: dayjs(今) })).总数,
    有效沟通: 有效.合计.有效,
    议题: (await 复盘主题of({ id: 老板, role: "ADMIN" } as never, undefined, { 范围: "all" })).总数,
    我的回顾跟进: Number(回顾.跟进笔数),
    项目列表: Number(项目们.总数),
  };
}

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
  for (const [名, 建] of [["前", 前建], ["后", 后建]] as const) {
    const c = await prisma.customer.create({ data: { name: `客户${名}`, phone: 名 === "前" ? "13900000011" : "13900000012", salesOwnerId: 老板, createdAt: 建 } });
    const p = await prisma.project.create({ data: { name: `项目${名}`, customerId: c.id, creatorId: 老板, ownerId: 老板, phase: "订单", node: "合同履约", amount: 名 === "前" ? 100 : 200, currency: "CNY", createdAt: 建 } as never });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板, kind: "node", fromPhase: null, toPhase: "线索", toNode: "线索验证", at: 建 } as never });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 老板, kind: "node", fromPhase: "商机", toPhase: "订单", toNode: "合同履约", at: 记 } as never });
    const f = await prisma.followUp.create({ data: { customerId: c.id, ownerId: 老板, type: "PHONE", title: "", content: `沟通${名}`, status: "已完成", occurredAt: 记 } });
    await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: "线索验证" } });
    await prisma.entBlocker.create({
      data: { code: `KX${名 === "前" ? "0001" : "0002"}`, projectId: p.id, followUpId: f.id, customerId: c.id, phase: "线索", type: "需求不清", impact: "一般", obstacle: "x", description: `卡点${名}`, dueDays: 3, dueAt: new Date(今.getTime() + 3 * 864e5), creatorId: 老板, status: "待接受" } as never,
    });
    await prisma.entCoachTopic.create({ data: { projectId: p.id, node: "线索验证", title: `议题${名}`, body: "x", authorId: 老板 } });
  }
});
afterEach(() => { vi.useRealTimers(); });
afterAll(async () => void (await prisma.$disconnect()));

describe("起算日七组数 + 首页 AI（库里真数）", () => {
  it("不设 = 和设远古日期逐项相等，且两份数据都在", async () => {
    await 设("");
    const 不设 = await 以谁的身份(老板, 量);
    await 设(远古);
    const 古 = await 以谁的身份(老板, 量);
    expect(不设).toEqual(古);
    expect(不设.报表线索).toBe(2);
    expect(不设.报表签约).toBe(2);
    expect(不设.业绩按人).toBe(300);
    expect([不设.复盘在跟, 不设.有效沟通, 不设.我的回顾跟进, 不设.项目列表]).toEqual([2, 2, 2, 2]);
    expect(不设.卡点).toBe(2);
    expect(不设.沟通).toBe(2);
    expect(不设.议题).toBe(2);
  });

  it("设在中间 = 只剩之后建档的；设将来 = 0", async () => {
    await 设(中间);
    const 中 = await 以谁的身份(老板, 量);
    expect(中.报表线索).toBe(1);
    expect(中.报表签约).toBe(1);
    expect(中.业绩按人).toBe(200);
    expect(中.卡点).toBe(1);
    expect(中.沟通).toBe(1);
    expect(中.议题).toBe(1);
    expect([中.复盘在跟, 中.有效沟通, 中.我的回顾跟进, 中.项目列表]).toEqual([1, 1, 1, 1]);
    await 设(将来);
    const 空 = await 以谁的身份(老板, 量);
    for (const k of ["报表线索", "报表签约", "业绩按人", "复盘在跟", "卡点", "沟通", "有效沟通", "议题", "我的回顾跟进", "项目列表"] as const) expect(空[k], k).toBe(0);
  });
});
