/**
 * T-0992：公海一次分 100 位后点「撤销」要二十几秒。两处按真发出去的句子钉住，结果照旧：
 * 核补的潜客培育动没动，不许把节点留痕整表分组；重建公海行查「恢复有效」日志，走部分索引、不翻全部客户日志。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import type { Prisma } from "@/generated/prisma";
import { resetDb } from "./reset";
import { 北京时刻 } from "./helpers/beijing-date";
import { 重建公海时刻 } from "@/lib/enterprise/restore-count";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 分配公海, 撤销公海 } from "@/app/(app)/customers/pool-actions";

const { 句, db } = await vi.hoisted(async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const 句: { query: string; params: string }[] = [];
  const db = new PrismaClient({ datasourceUrl: `${process.env.DATABASE_URL}?connection_limit=1`, log: [{ emit: "event", level: "query" }] });
  db.$on("query", (e) => { 句.push(e); });
  (globalThis as unknown as { prisma: unknown }).prisma = db; // 应用代码也用这一个，才抓得到它发的句子
  return { 句, db };
});
const 点 = vi.hoisted(() => ({ 我: {} as Record<string, unknown> }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 点.我 }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 领取时刻 = 北京时刻("2001-01-10 11:00"); // 编的时刻，只当参数传进去
const 前 = (分: number) => new Date(领取时刻.getTime() - 分 * 60_000);
const 恢复 = (at: Date, 位: { entityId?: string; ids?: string[] }): Prisma.AuditLogCreateManyInput =>
  ({ action: "pool-restore", entity: "Customer", entityId: 位.entityId ?? null, summary: "恢复", detail: 位.ids ? JSON.stringify({ ids: 位.ids }) : null, at, userId: "u", userName: "某" });

beforeEach(async () => { await resetDb(); invalidateSettingsCache(); vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterEach(() => vi.unstubAllEnvs());
afterAll(() => db.$disconnect());

describe("撤销公海分配：查恢复时刻不翻全部客户日志（T-0992）", () => {
  it("走「恢复有效」的部分索引，不走 entity 索引", async () => {
    句.length = 0;
    await 重建公海时刻(db, "客甲", 领取时刻);
    await vi.waitFor(() => expect(句.some((x) => x.params.includes("pool-restore"))).toBe(true));
    const { query, params } = 句.find((x) => x.params.includes("pool-restore"))!;
    let i = 0;
    const 值 = JSON.parse(params.replace(/(\d{4}-\d\d-\d\d[ T][\d:.]+ ?(?:UTC|Z|\+00:00))/g, '"$1"').replaceAll('""', '"')) as unknown[];
    const 填 = query.replace(/\?/g, () => { const v = 值[i++]; return typeof v === "number" ? String(v) : `'${String(v).replaceAll("'", "''")}'`; });
    const 计划 = (await db.$queryRawUnsafe<{ detail: string }[]>(`EXPLAIN QUERY PLAN ${填}`)).map((r) => r.detail).join("；");
    expect(计划).toContain("AuditLog_pool_restore_at_idx");
    expect(计划).not.toContain("AuditLog_entity_entityId_idx");
  });

  it("取值照旧：单条、批量都认，取领取之前最近一次；领取之后的、别人的不算；没恢复过回空", async () => {
    await db.auditLog.createMany({ data: [
      恢复(前(30), { entityId: "客甲" }), 恢复(前(20), { ids: ["客甲", "客乙"] }), 恢复(前(5), { entityId: "客乙" }), 恢复(前(-5), { entityId: "客甲" }),
    ] });
    expect(await 重建公海时刻(db, "客甲", 领取时刻)).toEqual(前(20));
    expect(await 重建公海时刻(db, "客乙", 领取时刻)).toEqual(前(5));
    expect(await 重建公海时刻(db, "客丙", 领取时刻)).toBeUndefined();
  });

  it("撤 20 位：节点留痕每句都带 projectId 条件，句数有上限，补的培育全删、客户全回公海", async () => {
    const 造人 = async (key: string, role: string, bizRole: string, line: string | null) => {
      const u = await db.user.create({ data: { email: `${key}@x`, name: `名${key}`, title: "", role, password: "x" } });
      await db.entMember.create({ data: { userId: u.id, bizRole, line } });
      return u;
    };
    const 管 = await 造人("管", "ADMIN", "director", null), 销 = await 造人("销", "SALES", "sales", "外贸"), 占位 = await 无负责人占位Id(db);
    点.我 = { id: 管.id, name: 管.name, email: "", role: 管.role, title: "", avatar: null };
    const ids: string[] = [];
    for (let i = 0; i < 20; i++) {
      const c = await db.customer.create({ data: { name: `客户${i}`, phone: `139000000${10 + i}`, salesOwnerId: 占位, bizLine: "外贸", pool: { create: { reason: "手动" } } } });
      ids.push(c.id);
    }
    const 分 = await 以谁的身份(管.id, () => 分配公海(ids, 销.id));
    if (!分.ok) throw new Error(JSON.stringify(分));
    expect(分.带过来?.培育).toHaveLength(20);
    句.length = 0;
    expect(await 以谁的身份(管.id, () => 撤销公海("分配", 分.原负责人 ?? [], 分.带过来, 销.id, 分.公海项目))).toMatchObject({ ok: true, updated: 20 });
    const 留痕 = 句.map((x) => x.query).filter((x) => x.includes("ProjectNodeLog"));
    expect(留痕.length).toBeGreaterThan(0);
    expect(留痕.filter((x) => x.includes("GROUP BY") || !/`projectId` (=|IN) ?\(?\?/.test(x))).toEqual([]);
    expect(留痕.length).toBeLessThanOrEqual(20 * 2);
    expect(句.length).toBeLessThanOrEqual(20 * 50);
    expect(await db.project.count()).toBe(0);
    expect(await db.customerPool.count()).toBe(20);
  });
});
