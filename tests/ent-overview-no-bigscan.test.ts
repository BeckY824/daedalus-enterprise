/**
 * T-1307：复盘页每天第一次打开要等几十秒——数据页签的「已排除历史导入」两句整表扫 AuditLog（正式库副本上几百 MB，磁盘缓存冷时逐页读盘）。
 * 这里把复盘页各页签真渲染一遍，收下实际跑的每一条 SQL 看查询计划：大表不许整表扫（只读索引的 COVERING 扫描不算）。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
process.env.CRM_ENTERPRISE = "1";
process.env.CRM_READ_POOL = "0";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const 收 = vi.hoisted(() => ({ sql: [] as string[], user: { id: "", name: "老板", email: "boss", role: "ADMIN" } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 收.user, getCurrentUser: async () => 收.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/packs/board/ui/overview/DataShell", () => ({ default: () => null }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
  raw.$on("query", (e) => 收.sql.push(e.query));
  return { prisma: 加上限定(raw as never), defaultClient: raw };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import OverviewPage from "@/app/(app)/overview/page";

/** 正式库里上百 MB 的表 */
const 大表 = ["AuditLog", "EntExternalRef", "EntImportRow", "EntImportBatch"];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(691 * 30 * 86_400_000));
  await resetDb();
  收.user.id = (await prisma.user.create({ data: { email: "boss", name: "老板", password: "x", role: "ADMIN" } })).id;
  // 放一条写入汇总：有它才会接着跑查撤回记录的那一句
  await prisma.auditLog.create({ data: { userId: "system", userName: "x", action: "update", entity: "Project", summary: "x", detail: JSON.stringify({ 批次: "e62k-20261008000000-abc123", 类: "写入", 计划: 1 }) } });
});
afterAll(async () => { vi.useRealTimers(); await prisma.$disconnect(); });

/** 这条计划里整表扫到的大表（认 SQL 里给表起的别名） */
function 扫到的大表(库: DatabaseSync, sql: string): string[] {
  const 名 = new Map(大表.map((t) => [t, t]));
  for (const m of sql.matchAll(/\b(?:FROM|JOIN)\s+(?:[`"]?main[`"]?\.)?[`"]?(\w+)[`"]?\s+(?:AS\s+)?[`"]?(\w+)/gi)) if (大表.includes(m[1])) 名.set(m[2], m[1]);
  const 行 = 库.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[];
  return 行.flatMap(({ detail }) => {
    const m = /^SCAN (?:main\.)?(\w+)(?!.*USING COVERING INDEX)/.exec(detail);
    return m && 名.has(m[1]) ? [`${名.get(m[1])}：${detail}`] : [];
  });
}

const 页签们: Record<string, Record<string, string>> = {
  任务: {},
  超时未跟: { tab: "todo", f: "overdue-follow" },
  卡点: { tab: "block" },
  沟通: { tab: "talk" },
  主题: { tab: "talk", tv: "topic" },
  有效沟通: { tab: "talk", tv: "eff" },
  数据现在: { tab: "data" },
  数据本月: { tab: "data", view: "本月" },
  数据本年: { tab: "data", view: "本年" },
};

describe("复盘页各页签不整表扫大表", () => {
  it.each(Object.entries(页签们))("%s", async (_名, sp) => {
    收.sql.length = 0;
    const 外 = await OverviewPage({ searchParams: Promise.resolve(sp) }) as { type: (p: unknown) => Promise<unknown>; props: unknown };
    await 外.type(外.props);
    await new Promise((r) => setTimeout(r, 100));
    const 查 = 收.sql.filter((s) => /^\s*(SELECT|WITH)\b/i.test(s));
    expect(查.length).toBeGreaterThan(0);
    if (sp.tab === "data") expect(查.some((s) => s.includes("AuditLog"))).toBe(true);
    const 库 = new DatabaseSync(path.resolve("prisma/test.db"), { readOnly: true });
    try {
      expect(查.flatMap((s) => 扫到的大表(库, s).map((d) => `${d} ← ${s.slice(0, 200)}`))).toEqual([]);
    } finally { 库.close(); }
  });
});
