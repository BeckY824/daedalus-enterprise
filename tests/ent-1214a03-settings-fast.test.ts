// 1214A-03 设置页提速第一步：索引迁移幂等 + 取数顺序（权限判断在取数之前，互不依赖的并行）
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");

const 根 = join(__dirname, "..");
const 迁移 = readFileSync(join(根, "migrations/20261214000000-ent-auditlog-action-at.sql"), "utf8");
const 体 = readFileSync(join(根, "src/app/(app)/settings/SettingsBody.tsx"), "utf8");

describe("1214A-03 操作日志两条部分索引", () => {
  const 建表 = () => {
    const db = new DatabaseSync(":memory:");
    db.exec('CREATE TABLE "AuditLog" ("id" TEXT PRIMARY KEY, "at" TEXT, "action" TEXT, "entity" TEXT, "entityId" TEXT, "summary" TEXT, "detail" TEXT)');
    // 与 schema 里原有的两条索引同形
    db.exec('CREATE INDEX "AuditLog_at_idx" ON "AuditLog"("at")');
    db.exec('CREATE INDEX "AuditLog_entity_entityId_idx" ON "AuditLog"("entity", "entityId")');
    return db;
  };
  const 计划 = (db: InstanceType<typeof DatabaseSync>, sql: string, ...参数: (string | number)[]) =>
    (db.prepare("EXPLAIN QUERY PLAN " + sql).all(...参数) as { detail: string }[]).map((x) => x.detail).join(" | ");

  it("迁移只加索引、IF NOT EXISTS，重复跑不抛，库里有两条部分索引、没有 (action, at) 全量索引", () => {
    const db = 建表();
    db.exec(迁移);
    db.exec(迁移);
    const 名 = (db.prepare("select name from sqlite_master where type='index' and tbl_name='AuditLog'").all() as { name: string }[]).map((x) => x.name);
    expect(名).toContain("AuditLog_export_at_idx");
    expect(名).toContain("AuditLog_ai_use_at_idx");
    expect(名).not.toContain("AuditLog_action_at_idx");
    expect(迁移.replace(/--.*$/gm, "")).not.toMatch(/\b(DROP|DELETE|UPDATE|INSERT)\b/i);
    expect(迁移.replace(/--.*$/gm, "").match(/WHERE "action" = '(export|ai_use)'/g)).toHaveLength(2);
    db.close();
  });
  it("两句目标查询（Prisma 参数化写法）命中部分索引；造几千行 update、不跑 ANALYZE，沟通改过没有那句仍走 (entity, entityId)", () => {
    const db = 建表();
    db.exec(迁移);
    const ins = db.prepare('INSERT INTO "AuditLog" VALUES (?,?,?,?,?,?,?)');
    for (let i = 0; i < 6000; i++) ins.run("u" + i, String(1000 + i), "update", "Customer", "c" + (i % 300), "改了", null);
    for (let i = 0; i < 30; i++) ins.run("e" + i, String(9000 + i), "export", "Customer", null, "导出", null);
    for (let i = 0; i < 30; i++) ins.run("a" + i, String(9000 + i), "ai_use", "Ai", "brief", "AI", null);
    // 不跑 ANALYZE：没有统计信息的库最容易被新索引带偏
    expect(db.prepare("select count(*) as n from sqlite_master where name='sqlite_stat1'").get()).toEqual({ n: 0 });
    // SettingsBody：auditLog.findMany({ where: { action: "export" }, orderBy: { at: "desc" }, take: 200 })
    expect(计划(db, 'SELECT * FROM "AuditLog" WHERE "action" = ? ORDER BY "at" DESC LIMIT ?', "export", 200)).toContain("AuditLog_export_at_idx");
    // ai-usage.ts：groupBy entityId，where action = ai_use 且 at >= 月初
    expect(计划(db, 'SELECT COUNT(*), "entityId" FROM "AuditLog" WHERE ("action" = ? AND "at" >= ?) GROUP BY "entityId"', "ai_use", "5000")).toContain("AuditLog_ai_use_at_idx");
    // follow-edited.ts 的「沟通改过没有」：entity = FollowUp 且 entityId in (...)，不能被新索引带去翻 update 行
    const 改过 = 计划(db,
      'SELECT "entityId", "action" FROM "AuditLog" WHERE ("entity" = ? AND ("action" = ? AND "entityId" IN (?,?,?) AND ("summary" LIKE ? OR "detail" LIKE ?))) GROUP BY "entityId", "action"',
      "FollowUp", "update", "a", "b", "c", "改了沟通%", '%"改了":%');
    expect(改过).toContain("AuditLog_entity_entityId_idx");
    expect(改过).not.toMatch(/AuditLog_(export|ai_use)_at_idx/);
    db.close();
  });
  it("schema.prisma 不再写 @@index([action, at])（部分索引只在迁移里）", () => {
    const s = readFileSync(join(根, "prisma/schema.prisma"), "utf8");
    const m = s.match(/model AuditLog \{[\s\S]*?\n\}/);
    expect(m?.[0]).not.toContain("@@index([action");
  });
});

describe("1214A-03 SettingsBody 取数顺序", () => {
  const 位 = (s: string) => { const i = 体.indexOf(s); expect(i, s).toBeGreaterThan(-1); return i; };
  it("要先过权限判断的取数，都排在 范围 / 可进 / 日志范围 算出来之后", () => {
    const 判 = 位("const 日志范围 = ");
    expect(位("const 范围 = 设置范围of")).toBeLessThan(判);
    for (const k of ["const logs读 = 读操作日志页(", "const 拦截记录读 = ", "const 导出日志读 = 可进 ?", "const 企业选项读 = !只个人 ?", "const 项目设置底读 = business.projectMode && !只个人"]) {
      expect(位(k), k).toBeGreaterThan(判);
    }
    expect(位("const 导出日志读")).toBeGreaterThan(位("const 可进 = "));
  });
  it("第一批、第二批各是一个 Promise.all，不再逐句 await 老的串行写法", () => {
    expect(体).toContain("const [[llm, business, aiUsage, 机器], users, 无效数们,");
    expect(体).toContain("const [{ 行们: logs, 更早: 日志更早 }, 拦截记录, 项目设置底, 导出日志, 企业选项, 飞书开着] = await Promise.all([");
    expect(体).not.toMatch(/const logs = await 读操作日志/);
    expect(体).not.toMatch(/const 导出日志 = 可进 \? await/);
  });
});
