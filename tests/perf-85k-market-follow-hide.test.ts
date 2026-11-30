/**
 * 市场视角看已分出去的项目上的沟通（P-看-20，E-490 / E-497，11-28 口径 A）的性能：85k 级数据上，
 * 「被遮」的判定不再往 where 里挂 `project: { is: { pooledAt: null, ownerId ≠ 我, members none } }` 那种跨表子查询
 * （Prisma 会生成不相关子查询，SQLite 每句先物化「所有没进公海的项目的全部沟通」，c2 副本上每句多 35–60 ms，数据翻倍开销也翻倍），
 * 改成先判出被遮项目 id（market-view-db.ts 被遮项目们），where 只带 `projectNode: { projectId: { in: [...] } }`，走 FollowUpProject_projectId_idx。
 * 这里在 8.5 万条沟通 + 8.5 万个项目上钉：客户页汇总那几句（一位 / 汇总 aggregate）的计划不扫项目表、仍走 (customerId, occurredAt)，每句中位数在线内。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { PrismaClient } from "@/generated/prisma";
import { 加上限定, 看全部 } from "@/lib/team-scope";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等日志齐 } from "./query-log";

const 客户数 = 2000;
const 总数 = 85_000;
const 批 = 2500;

beforeAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  await resetDb();
  await prisma.user.create({ data: { id: "u-mh", email: "mh@x.com", name: "我", password: "x", role: "ADMIN" } });
  for (let i = 0; i < 客户数; i += 批) {
    await prisma.customer.createMany({ data: Array.from({ length: Math.min(批, 客户数 - i) }, (_, k) => ({ id: `mh-c${i + k}`, name: `客户${i + k}`, phone: `139${String(10_000_000 + i + k)}`, salesOwnerId: "u-mh" })) });
  }
  const 起 = Date.UTC(2026, 0, 1);
  for (let i = 0; i < 总数; i += 批) {
    const n = Math.min(批, 总数 - i);
    await prisma.project.createMany({ data: Array.from({ length: n }, (_, k) => ({ id: `mh-p${i + k}`, name: `项目${i + k}`, customerId: `mh-c${(i + k) % 客户数}`, ownerId: "u-mh", creatorId: "u-mh" })) });
    await prisma.followUp.createMany({ data: Array.from({ length: n }, (_, k) => ({ id: `mh-f${i + k}`, type: "PHONE", title: "跟进", content: "跟进", customerId: `mh-c${(i + k) % 客户数}`, ownerId: "u-mh", occurredAt: new Date(起 + (i + k) * 60_000) })) });
    await prisma.followUpProject.createMany({ data: Array.from({ length: n }, (_, k) => ({ followUpId: `mh-f${i + k}`, projectId: `mh-p${i + k}`, node: "lead" })) });
  }
  // 查询计划看统计信息：和正式库一样跑一遍 ANALYZE
  await prisma.$executeRawUnsafe("ANALYZE");
}, 600_000);

afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await resetDb();
});

describe("查询计划：被遮项目 id 列表 + 85k 级数据", () => {
  const 截 = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `${process.env.DATABASE_URL}?connection_limit=1`, log: [{ emit: "event", level: "query" }] });
  const 句们: { query: string; params: string }[] = [];
  (截 as unknown as { $on: (e: "query", f: (q: { query: string; params: string }) => void) => void }).$on("query", (q) => 句们.push(q));
  const 限 = 加上限定(截);
  afterAll(async () => { await 截.$disconnect(); });

  async function 量(fn: () => Promise<unknown>): Promise<{ sql: string; 计划: string; 中位毫秒: number }> {
    process.env.CRM_ENTERPRISE = "1";
    忘掉企业版范围();
    await 等日志齐(截, 句们);
    句们.length = 0;
    await 看全部(fn);
    await 等日志齐(截, 句们);
    const 主 = 句们.filter((q) => q.query.startsWith("SELECT") && q.query.includes("FROM `main`.`FollowUp`")).at(-1)!;
    const 计划 = (await prisma.$queryRawUnsafe<{ detail: string }[]>(`EXPLAIN QUERY PLAN ${主.query}`, ...JSON.parse(主.params))).map((r) => r.detail).join("\n");
    const 用时: number[] = [];
    for (let i = 0; i < 15; i++) {
      const t = performance.now();
      await 看全部(fn);
      用时.push(performance.now() - t);
    }
    用时.sort((a, b) => a - b);
    return { sql: 主.query, 计划, 中位毫秒: 用时[7] };
  }

  // 这位客户 42 位名下约 42 条沟通；被遮的项目 = 其中几个
  const 客 = "mh-c42";
  const 这位的项目 = Array.from({ length: 42 }, (_, k) => `mh-p${42 + k * 客户数}`);
  const 被遮 = { projectNode: { projectId: { in: 这位的项目.slice(0, 20) } } };
  const 序 = [{ occurredAt: "desc" as const }, { id: "desc" as const }];

  it("客户页一页：customerId = ? + 按 id 列表遮，走 (customerId, occurredAt)，不扫项目表", async () => {
    const r = await 量(() => 限.followUp.findMany({
      where: { AND: [{ customerId: 客 }, { OR: [{ projectNode: null }, { projectNode: { projectId: { in: 这位的项目 } } }] }, { NOT: 被遮 }] },
      orderBy: 序, take: 51, select: { id: true },
    }));
    expect(r.sql).toContain("`customerId` = ?");
    expect(r.计划).toContain("FollowUp_customerId_occurredAt_idx");
    expect(r.计划).not.toContain("Project_pooledAt_idx");
    expect(r.计划).not.toMatch(/SCAN (`?main`?\.)?`?Project`?(\s|$)/);
    expect(r.中位毫秒).toBeLessThan(15);
  });

  it("被遮汇总（条数 + 最近时间）：按 customerId + projectId in 走索引，不扫项目表", async () => {
    const r = await 量(() => 限.followUp.aggregate({
      where: { AND: [{ customerId: { in: [客] } }, 被遮, { projectNode: { projectId: { in: 这位的项目 } } }] },
      _count: { _all: true }, _max: { occurredAt: true },
    }));
    expect(r.计划).not.toContain("Project_pooledAt_idx");
    expect(r.计划).not.toMatch(/SCAN (`?main`?\.)?`?Project`?(\s|$)/);
    expect(r.计划).not.toContain("SCAN FollowUp");
    expect(r.中位毫秒).toBeLessThan(15);
  });
});
