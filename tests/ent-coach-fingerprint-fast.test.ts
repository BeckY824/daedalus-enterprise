/**
 * T-0747：教练名单开着时，每次提交后的下一次读组织都要付一遍「已结项转手」的轻指纹（coach-scope-closed.ts 现指纹），全员都付。
 * 正式库副本实测（8.4 万项目、14.8 万留痕）改前约 0.1 秒、大头是整表扫 Project。这里钉三样（不钉毫秒）：
 * 1) 指纹只发 2 句（原来 3 句）；2) 带统计表时项目那句只扫覆盖索引、留痕那句不连项目表，别的项目查询不被新索引带走（T-0453 出过）；
 * 3) 失效正确：转手、放回公海、重开、改结束时间、删项目后，下一次读组织立刻是新范围。数据编造，时刻都是固定的小数字。
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from "vitest";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { PrismaClient } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 等日志齐 } from "./query-log";
import { 取已结项转手, 忘掉已结项转手缓存 } from "@/lib/enterprise/coach-scope-closed";
import { 教练范围开关key, 教练范围名单key, 教练名单内项目, 教练结项修正 } from "@/lib/enterprise/coach-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 读组织于 } from "@/lib/enterprise/org";
import { 加上限定, 看全部 } from "@/lib/team-scope";

const 时 = (n: number) => new Date(n * 1000);
const 迁移 = "migrations/20261221110000-ent-coach-fingerprint-idx.sql";
let 客户 = "";

beforeAll(() => { process.env.CRM_ENTERPRISE = "1"; });
beforeEach(async () => {
  await resetDb();
  忘掉已结项转手缓存();
  for (const [id, role] of [["fpc", "coach"], ["fa", "sales"], ["fb", "sales"]]) {
    await prisma.user.create({ data: { id, email: `${id}@x`, name: id, password: "x", role: "SALES" } });
    await prisma.entMember.create({ data: { userId: id, bizRole: role } });
  }
  await prisma.setting.createMany({ data: [{ key: 教练范围开关key, value: "true" }, { key: 教练范围名单key, value: JSON.stringify({ fpc: ["fa"] }) }] });
  客户 = (await prisma.customer.create({ data: { name: "指纹客户", phone: "13800007471", salesOwnerId: "fa" } })).id;
});
afterAll(async () => { delete process.env.CRM_ENTERPRISE; 忘掉已结项转手缓存(); await prisma.$disconnect(); });

const 建项目 = (ownerId: string, 结束: number | null) => prisma.project.create({ data: { name: "p", customerId: 客户, ownerId, creatorId: ownerId, phase: "订单", node: "交付", closedAt: 结束 === null ? null : 时(结束) } });
/** 改负责人 + 留痕，同转让 / 放回公海的真实写法（一个事务） */
const 转 = (id: string, 从: string, 到: string, at: number, kind = "transfer") => prisma.$transaction([
  prisma.project.update({ where: { id }, data: { ownerId: 到 } }),
  prisma.projectNodeLog.create({ data: { projectId: id, userId: 从, at: 时(at), kind, fromOwnerId: 从, toOwnerId: 到, toPhase: "订单", toNode: "交付" } }),
]);
/** 教练现在看不看得到（详情那条判定）+ 列表那条修正，两边都从刚读的组织来 */
const 看 = async (id: string) => {
  const org = await 读组织于(prisma);
  const p = await prisma.project.findUnique({ where: { id }, select: { id: true, ownerId: true } });
  return { 详情: p ? 教练名单内项目(org, "fpc", p) : null, 修正: 教练结项修正(org, ["fa"]) };
};

describe("失效正确：改完下一次读组织立刻是新范围", () => {
  it("已结束项目转给名单外的人：仍看得到（按结束时的负责人），列表补进来", async () => {
    const p = await 建项目("fa", 100);
    expect(await 看(p.id)).toEqual({ 详情: true, 修正: { 加: [], 减: [] } });
    await 转(p.id, "fa", "fb", 200);
    expect(await 看(p.id)).toEqual({ 详情: true, 修正: { 加: [p.id], 减: [] } });
  });
  it("名单外的人结束的项目放回公海后被名单里的人接走：看不到，列表剔出去", async () => {
    const p = await 建项目("fb", 100);
    expect((await 看(p.id)).详情).toBe(false);
    await 转(p.id, "fb", "fa", 200, "pool-release");
    expect(await 看(p.id)).toEqual({ 详情: false, 修正: { 加: [], 减: [p.id] } });
  });
  it("留痕时刻比库里最近一条还早（补录）：条数变了照样失效", async () => {
    const 旧 = await 建项目("fa", 100);
    await 转(旧.id, "fa", "fb", 900);
    const p = await 建项目("fa", 100);
    await 看(p.id);
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: "fa", at: 时(200), kind: "transfer", fromOwnerId: "fb", toOwnerId: "fa", toPhase: "订单", toNode: "交付" } });
    expect((await 看(p.id)).详情).toBe(false);
  });
  it("重开：按现在的负责人，修正清空", async () => {
    const p = await 建项目("fa", 100);
    await 转(p.id, "fa", "fb", 200);
    expect((await 看(p.id)).详情).toBe(true);
    await prisma.project.update({ where: { id: p.id }, data: { closedAt: null } });
    expect(await 看(p.id)).toEqual({ 详情: false, 修正: { 加: [], 减: [] } });
  });
  it("改结束时间（挪到转手之后）：结束时的负责人变成接手的人", async () => {
    const p = await 建项目("fa", 100);
    await 转(p.id, "fa", "fb", 200);
    expect((await 看(p.id)).详情).toBe(true);
    await prisma.project.update({ where: { id: p.id }, data: { closedAt: 时(300) } });
    expect(await 看(p.id)).toEqual({ 详情: false, 修正: { 加: [], 减: [] } });
  });
  it("删项目：修正里不再有它", async () => {
    const p = await 建项目("fa", 100);
    await 转(p.id, "fa", "fb", 200);
    expect((await 看(p.id)).修正.加).toEqual([p.id]);
    await prisma.project.delete({ where: { id: p.id } });
    expect((await 看(p.id)).修正).toEqual({ 加: [], 减: [] });
  });
});

describe("回收站", () => {
  it("删进回收站再恢复：恢复后下一次读组织修正里就有它", async () => {
    const p = await 建项目("fa", 100);
    await 转(p.id, "fa", "fb", 200);
    expect((await 看(p.id)).修正.加).toEqual([p.id]);
    await prisma.project.updateMany({ where: { id: p.id }, data: { deletedAt: 时(300) } });
    expect((await 看(p.id)).修正.加).toEqual([]);
    await 看已删(() => prisma.project.updateMany({ where: { id: p.id }, data: { deletedAt: null } }));
    expect((await 看(p.id)).修正.加).toEqual([p.id]);
  });
});

/** 真发出去的指纹句子（表已在缓存里，第二次只查指纹；取库指纹回 null = 每次都查） */
async function 指纹句们(带限定: boolean): Promise<string[]> {
  const 句: { query: string }[] = [];
  const db = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
  db.$on("query", (e) => { 句.push(e); });
  try {
    // 两条真实入口：读组织用带限定的客户端（软删条件会并进句子里）、算范围用不带的
    const 用 = 带限定 ? 加上限定(db) : db;
    const 取 = (现: number) => 看全部(() => 取已结项转手(用, ["fa"], () => 现, () => null));
    await 取(1);
    await 等日志齐(db, 句);
    句.length = 0;
    await 取(2);
    await 等日志齐(db, 句);
    return 句.map((x) => x.query);
  } finally { await db.$disconnect(); }
}

describe("指纹句子：条数与查询计划", () => {
  it.each([["读组织（带软删条件）", true], ["算范围（不带）", false]] as const)("%s：只发 2 句（留痕一句、已结束项目一句）", async (_名, 带限定) => {
    const 句 = await 指纹句们(带限定);
    expect(句.length, 句.join("\n")).toBe(2);
  });

  it.each([["读组织（带软删条件）", true], ["算范围（不带）", false]] as const)("%s：仿正式库的统计表下项目那句只扫新覆盖索引、留痕那句不连项目表；别的项目查询不用新索引", async (_名, 带限定) => {
    const 句 = await 指纹句们(带限定);
    const 目录 = mkdtempSync(path.join(tmpdir(), "ent-coach-fp-"));
    const 文件 = path.join(目录, "stat.db");
    try {
      const 源 = new DatabaseSync(path.resolve("prisma/test.db"), { readOnly: true });
      const ddl = (源.prepare(`SELECT sql FROM sqlite_master WHERE tbl_name IN ('Project', 'ProjectNodeLog') AND type IN ('table', 'index') AND sql IS NOT NULL ORDER BY type DESC`).all() as { sql: string }[]).map((r) => r.sql);
      源.close();
      const 建 = new DatabaseSync(文件);
      for (const s of ddl) 建.exec(s);
      建.exec(readFileSync(迁移, "utf8")); // 幂等：测试库里已经有也不抛
      建.exec("ANALYZE");
      建.exec("DELETE FROM sqlite_stat1");
      建.exec("DROP TABLE IF EXISTS sqlite_stat4");
      const 插 = 建.prepare("INSERT INTO sqlite_stat1(tbl, idx, stat) VALUES (?, ?, ?)");
      // 正式库副本 ANALYZE 读出的形状（只有行数和平均每值行数）；新索引那两行也按 ANALYZE 后的样子写
      for (const [t, i, s] of [
        ["Project", "Project_ownerId_idx", "84249 2341"], ["Project", "Project_customerId_idx", "84249 1"], ["Project", "Project_updatedAt_idx", "84249 2"],
        ["Project", "Project_phase_updatedAt_idx", "84249 28083 2"], ["Project", "Project_deletedAt_idx", "84249 570"], ["Project", "Project_createdAt_idx", "84249 2"],
        ["Project", "Project_closed_updatedAt_idx", "62290 570 2 2"], ["Project", "sqlite_autoindex_Project_1", "84249 1"],
        ["ProjectNodeLog", "ProjectNodeLog_kind_fromOwnerId_projectId_idx", "148326 37082 1855 2"], ["ProjectNodeLog", "ProjectNodeLog_projectId_at_idx", "148326 2 1"],
        ["ProjectNodeLog", "sqlite_autoindex_ProjectNodeLog_1", "148326 1"],
      ]) 插.run(t, i, s);
      建.close(); // 统计只在连接打开时读
      const 库 = new DatabaseSync(文件);
      const 计划 = (sql: string) => (库.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((r) => r.detail).join("\n");
      try {
        const 留痕计 = 计划(句.find((q) => /ProjectNodeLog/.test(q))!);
        const 项目计 = 计划(句.find((q) => !/ProjectNodeLog/.test(q))!);
        expect(留痕计).not.toMatch(/JOIN|j0/);
        expect(留痕计).toMatch(/SEARCH .*USING INDEX ProjectNodeLog_kind_fromOwnerId_projectId_idx/);
        expect(项目计).toMatch(/COVERING INDEX Project_closed_updatedAt_idx/);
        for (const q of [
          `SELECT * FROM "Project" WHERE "deletedAt" IS NULL ORDER BY "updatedAt" DESC LIMIT 20`,
          `SELECT * FROM "Project" WHERE "closedAt" IS NULL AND "ownerId" = ?`,
          `SELECT * FROM "Project" WHERE "phase" = ? AND "deletedAt" IS NULL ORDER BY "updatedAt" DESC LIMIT 20`,
          `SELECT * FROM "Project" WHERE "customerId" IN (?, ?) AND "result" IS NULL`,
          `SELECT * FROM "Project" WHERE "ownerId" IN (?, ?) AND "result" IS NOT NULL AND "closedAt" >= ? AND "closedAt" < ?`,
        ]) expect(计划(q), q.slice(0, 160)).not.toMatch(/Project_closed_updatedAt_idx/);
      } finally { 库.close(); }
    } finally { rmSync(目录, { recursive: true, force: true }); }
  });

  it("迁移只加索引、幂等", () => {
    const sql = readFileSync(迁移, "utf8").replace(/^--.*$/gm, "");
    expect(sql.match(/CREATE INDEX IF NOT EXISTS/g)?.length).toBe(1);
    expect(sql).not.toMatch(/ProjectNodeLog/); // (kind, at) 会带歪「按 kind 过滤再连项目表」的查询，见迁移注释
    expect(sql).not.toMatch(/\b(DROP|DELETE|UPDATE|INSERT|ALTER)\b/);
  });
});
