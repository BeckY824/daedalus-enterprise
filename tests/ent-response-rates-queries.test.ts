/**
 * 按人三个率的查询句数（T-0865）：停表开着时接收设置版本、请假、日例外一次取齐，句数不随人数涨。
 * 造数里有请假、没有版本行的人、按天点灭、约了夜里回复时间；时刻固定毫秒注入。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

// 数 SQL（同 tests/ent-ai-process-note-batch.test.ts）
const 记数 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    async $disconnect() {
      记数.们.delete(this as never);
      return super.$disconnect();
    }
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记数.开 && !是连接探测(e.query)) 记数.句.push(e.query); });
      记数.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 都等齐, 是连接探测 } from "./query-log";
import { 按人三率 } from "@/lib/enterprise/response-rates";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 设停表开关, 设日例外, 存停表设置 } from "@/lib/enterprise/stop-clock-settings";
import { 北京日, 设公司自定日, 设免打扰 } from "@/lib/enterprise/cn-workday";

const 天 = 86_400_000;
/** 北京时间周一 00:00（纪元第 0 天是周四，+4 天是周一） */
const 周一 = (4 + 3205 * 7) * 天 - 8 * 3_600_000;
const 时 = (第几天: number, 点: number, 分 = 0) => new Date(周一 + 第几天 * 天 + 点 * 3_600_000 + 分 * 60_000);
const 段 = { from: 时(-7, 0), to: 时(21, 0) };
const 现在 = 时(14, 12);

/** 六种人轮着造：没版本行的普通人、关过两天接收、约夜里回复（开夜间）、周末点灭、改过开关、没版本行但没回 */
async function 造(人数: number) {
  await resetDb();
  invalidateSettingsCache();
  await 写能力开关("receive-calendar", true);
  invalidateSettingsCache();
  await 设停表开关(true, 时(-7, 0));
  const 人们: string[] = [];
  for (let i = 0; i < 人数; i++) {
    const u = await prisma.user.create({ data: { email: `q${i}@t`, password: "x", name: `人${i}`, role: "SALES" } });
    人们.push(u.id);
    const c = await prisma.customer.create({ data: { name: `测试句数公司${i}`, phone: `139001${String(i).padStart(5, "0")}`, salesOwnerId: u.id } });
    const 类 = i % 6;
    if (类 === 1) { await 存停表设置(u.id, { 接收: false }, 时(-7, 1)); await 存停表设置(u.id, { 接收: true }, 时(2, 9)); }
    if (类 === 2) await 存停表设置(u.id, { 夜间: true }, 时(-7, 1));
    if (类 === 3) await 设日例外(u.id, 北京日(时(5, 12)), false, 时(-7, 1));
    if (类 === 4) await 存停表设置(u.id, { 周末: false }, 时(-7, 1));
    // 分配时刻、约定回复时间、回复时刻
    const [分于, 约, 回于] = 类 === 1 ? [时(0, 10), undefined, 时(2, 9, 20)]
      : 类 === 2 ? [时(0, 10), 时(0, 23), 时(1, 9, 20)]
      : 类 === 3 ? [时(4, 23), undefined, 时(6, 9, 20)]
      : 类 === 5 ? [时(0, 10), undefined, 时(3, 10)]
      : [时(0, 10), undefined, 时(0, 10, 20)];
    const p = await prisma.project.create({ data: { customerId: c.id, creatorId: u.id, ownerId: u.id, name: `q${i}`, phase: "线索", node: "线索验证", createdAt: 分于, replyStartAt: 约 } });
    await prisma.entLeadAssign.create({ data: { projectId: p.id, toUserId: u.id, byUserId: u.id, createdAt: 分于, month: "m" } });
    await prisma.followUp.create({ data: {
      customerId: c.id, ownerId: u.id, type: "CALL", title: "电话沟通", content: "和客户确认了型号和交期，下周发方案", createdAt: 回于,
      projectNode: { create: { projectId: p.id, node: "线索验证" } },
    } });
  }
  return 人们;
}

async function 量(人数: number) {
  const 人们 = await 造(人数);
  const 算 = () => 按人三率(人们, { ...段, 现在 });
  await 算(); // 先热设置缓存
  记数.句 = []; 记数.开 = true; await 都等齐(记数.们, 记数.句); 记数.句 = [];
  const 出 = await 算();
  await 都等齐(记数.们, 记数.句); 记数.开 = false;
  return { 句数: 记数.句.length, 响应: 人们.map((id) => `${出.get(id)!.首通.分子}/${出.get(id)!.首通.分母} ${出.get(id)!.有效.分子}/${出.get(id)!.有效.分母}`) };
}

beforeEach(() => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  忘掉企业版范围();
  设公司自定日([]);
  设免打扰({ 起: 22, 止: 8.5 }, undefined);
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

describe("按人停表的设置一次取齐", () => {
  it("2 人和 12 人查询句数相同；请假、无版本行、点灭、约夜里回复的结果逐项不变", async () => {
    const 少 = await 量(2);
    const 多 = await 量(12);
    console.log(`查询句数 2 人 ${少.句数}，12 人 ${多.句数}`);
    // 开了夜间的那位：约在夜里 = 夜里照走，次日早上回的算迟；周六点灭的那位：周日回的算按时
    const 一轮 = ["1/1 1/1", "1/1 1/1", "0/1 0/1", "1/1 1/1", "1/1 1/1", "0/1 0/1"];
    expect(少.响应).toEqual(一轮.slice(0, 2));
    expect(多.响应).toEqual([...一轮, ...一轮]);
    expect(Math.abs(多.句数 - 少.句数)).toBeLessThanOrEqual(1);
  });
});
