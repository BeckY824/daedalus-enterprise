/**
 * 设置页「试算」补首页卡（本月新增、重点项目、暂未跟进）、本月赢单、订单阶段（240 第 2 条）：
 * 试算给的「以后」= 真存了这个日期之后各处取数函数（数首页卡、项目名单 ss=1）给的数，逐项相等；没设 = 「现在」列和没这个功能时一样。
 * 年份固定远期、时钟注入，不依赖真实今天。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 首页卡条件 } from "@/lib/project-core/home-cards";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 数首页卡 } from "@/lib/enterprise/home-cards-db";
import { 统计起算key, 统计起算条件 } from "@/lib/biz-core/stats-start";
import { 试算起算日 } from "@/lib/flows/stats-start-trial";
import { 试算统计起算 } from "@/app/(app)/settings/stats-start-trial-actions";

const 年 = 2099;
const 起算日 = `${年}-03-10`;
/** 起算日北京 00:00 前后各 1 秒（北京 0 点 = 前一天 UTC 16:00） */
const 前 = new Date(Date.UTC(年, 2, 9, 15, 59, 59));
const 当天 = new Date(Date.UTC(年, 2, 9, 16, 0, 0));
const 后 = new Date(Date.UTC(年, 2, 20, 4, 0, 0));
/** 注入的时钟：起算日之后的一天，本月 = 起算日所在的月 */
const 今 = new Date(Date.UTC(年, 2, 25, 4, 0, 0));

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, bizRole: string, managerId?: string, role = "SALES"): Promise<人> => {
  const email = `${key}@x`;
  const u = await prisma.user.create({ data: { email, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };
const 设起算 = async (v: string | null) => { await setSetting(统计起算key, v ?? ""); invalidateSettingsCache(); 忘掉企业版范围(); };

let 总管: 人, 销管: 人, 销售: 人;
let 客户: string;

async function 建(o: Record<string, unknown>) {
  return prisma.project.create({ data: { customerId: 客户, creatorId: 销售.id, ownerId: 销售.id, phase: "线索", node: "线索验证", currency: "CNY", ...o } as never });
}

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  总管 = await 造人("zong", "director", undefined, "ADMIN");
  销管 = await 造人("smgr", "sales_mgr");
  销售 = await 造人("sale", "sales", 销管.id);
  客户 = (await prisma.customer.create({ data: { name: "示例客户", phone: "13900000001", salesOwnerId: 销售.id, createdAt: 前 } })).id;
  const 赢 = new Date(今.getTime() - 86_400_000);
  await 建({ name: "前建重点", createdAt: 前, level: "S", phase: "商机", node: "明确需求" });
  await 建({ name: "后建重点", createdAt: 后, level: "A", phase: "商机", node: "明确需求" });
  await 建({ name: "前建线索", createdAt: 前 });
  await 建({ name: "后建线索", createdAt: 后 });
  const 前订单 = await 建({ name: "前建订单", createdAt: 前, phase: "订单", node: "签约" });
  const 后订单 = await 建({ name: "后建订单", createdAt: 后, phase: "订单", node: "签约" });
  await 建({ name: "后建订单二", createdAt: 当天, phase: "订单", node: "签约" });
  // 放回公海的订单：页面（数据页阶段）不数它，试算也不能数（249-C）
  await 建({ name: "公海订单", createdAt: 后, phase: "订单", node: "签约", pooledAt: 今 });
  // 赢单留痕挂在真在订单的两单上（T-0219：只数现在还在订单的）
  for (const p of [前订单, 后订单]) {
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 销售.id, at: 赢, kind: "node", fromPhase: "商机", fromNode: "明确需求", toPhase: "订单", toNode: "签约" } as never });
  }
});
afterAll(async () => void (await prisma.$disconnect()));

const 行们 = async (已存: string | null, 试: string) => Object.fromEntries(((await 试算起算日(试, 已存, 今)) ?? []).map((r) => [r.名, r]));

describe("试算补的几行：以后 = 真存了之后各处的数", () => {
  it("多出首页卡三行、本月赢单、订单阶段；没设时「现在」列是全部", async () => {
    const 行 = await 行们(null, 起算日);
    for (const 名 of ["首页「本月新增」卡", "首页「重点项目」卡", "首页「暂未跟进」卡", "本月赢单", "订单阶段的项目（数据页阶段）"]) expect(行[名]).toBeTruthy();
    expect(行["首页「重点项目」卡"].现在).toBe(2);
    expect(行["首页「重点项目」卡"].以后).toBe(1);
    expect(行["本月赢单"]).toMatchObject({ 现在: 2, 以后: 1 });
    expect(行["订单阶段的项目（数据页阶段）"]).toMatchObject({ 现在: 3, 以后: 2 });
  });

  it("总管理：真存了起算日后，首页卡与项目名单的数逐项 = 试算「以后」", async () => {
    const 试 = await 行们(null, 起算日);
    await 设起算(起算日);
    const 数 = await 以(总管, () => 数首页卡(总管, 今, ["month-new", "key", "no-follow"]));
    expect(数["month-new"] ?? 0).toBe(试["首页「本月新增」卡"].以后);
    expect(数.key ?? 0).toBe(试["首页「重点项目」卡"].以后);
    expect(数["no-follow"] ?? 0).toBe(试["首页「暂未跟进」卡"].以后);
    const 列表 = async (sp: Record<string, string>) => (await 以(总管, () => 读项目列表(总管 as never, { ...sp, ss: "1" }, 公海超时收回))).总数;
    // 本月赢单的名单用真实「本月」、取不到注入时钟：改用真存了之后读起算条件那条路 + 同一个卡条件、同一个注入时钟数
    const 赢条件 = 首页卡条件("month-won", await 生效组织规则(), 字典of(true), 今);
    expect(await prisma.project.count({ where: { AND: [赢条件, ...((await 统计起算条件()) ? [(await 统计起算条件())!] : [])] } })).toBe(试["本月赢单"].以后);
    expect(await 列表({ phase: "订单" })).toBe(试["订单阶段的项目（数据页阶段）"].以后);
  });

  it("销售管理：试算只给系统管理员，销售管理调进来被拒；他自己的首页卡只数自己那一圈（不等于全员的试算数）", async () => {
    mocks.user = { ...销管 };
    const r = await 试算统计起算(起算日);
    expect(r).toEqual({ ok: false, error: "只有系统管理员能试算" });
    await 设起算(起算日);
    const 数 = await 以(销管, () => 数首页卡(销管, 今, ["key", "month-new"]));
    // 销售管理这一圈 = 自己 + 下属（销售），项目都是销售建的：圈里有数，且和全员（总管理）一致只因为这批项目都在他圈里
    const 总 = await 以(总管, () => 数首页卡(总管, 今, ["key", "month-new"]));
    expect(数.key ?? 0).toBe(总.key ?? 0);
    expect(数["month-new"] ?? 0).toBe(总["month-new"] ?? 0);
  });

  it("行名：「复盘在跟项目」改名、没有「本月新建的项目」重复行、各行名不重复；订单阶段不数放回公海的", async () => {
    const 行 = await 试算起算日(起算日, null, 今);
    const 名们 = 行!.map((r) => r.名);
    expect(new Set(名们).size).toBe(名们.length);
    expect(名们).toContain("复盘在跟项目");
    expect(名们).not.toContain("在跟项目（首页重点项目、复盘）");
    expect(名们.some((n) => n.startsWith("本月新建的项目"))).toBe(false);
    const 订单 = 行!.find((r) => r.名 === "订单阶段的项目（数据页阶段）")!;
    expect(订单).toMatchObject({ 现在: 3, 以后: 2 });
  });

  it("设得很早：「以后」列和没设的「现在」列逐项相等", async () => {
    const 行 = await 行们(null, `${年 - 50}-01-01`);
    for (const r of Object.values(行)) expect(r.以后).toBe(r.现在);
    // 按钮防连点：忙的时候不再发第二次
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("src/app/(app)/settings/StatsStartRow.tsx", "utf8")).toMatch(/试忙/);
  });
});

describe("试算表 390 宽不溢出（钉写法；实机宽度由实操量）", () => {
  it("表格定宽 100%、位置列可换行、数字两列定宽", async () => {
    const { readFileSync } = await import("node:fs");
    const s = readFileSync("src/app/(app)/settings/StatsStartRow.tsx", "utf8");
    // 行内样式搬进 class（org-trial-table，样式在 09-board-nav.css）
    expect(s).toMatch(/org-trial-table/);
    const css = readFileSync("src/app/styles/09-board-nav.css", "utf8");
    expect(css).toMatch(/\.org-trial-table \{[^}]*table-layout: fixed/);
    expect(css).toMatch(/overflow-wrap: anywhere/);
    expect(css).toMatch(/\.org-trial-table \{[^}]*width: 100%/);
  });
});
