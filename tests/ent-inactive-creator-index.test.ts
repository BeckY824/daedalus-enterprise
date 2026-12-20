/**
 * T-0565 ①：CustomerOwnerLog (kind, fromOwnerId) 索引（迁移 20261220110000）。
 * 正式库有 sqlite_stat1（ANALYZE 过）、测试库没有：新索引没有统计行，规划器按默认估计，可能抢走别的查询（同 T-0453 审查）。
 * 这里按测试库真实的 CustomerOwnerLog 表和索引建临时库，写进仿正式库的统计行（不含新索引那一行），重开连接后看查询计划：
 * 按客户查转让记录的几条仍走 customerId 开头的原索引，不用新索引；条件那句（按 kind + fromOwnerId）本身用新索引或按客户走都可以，不钉。
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const 新索引 = "CustomerOwnerLog_kind_fromOwnerId_idx";
let 目录 = "";
const 计划们 = (sql: string) => {
  const 库 = new DatabaseSync(path.join(目录, "stat.db"));
  try { return (库.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((r) => r.detail).join("\n"); } finally { 库.close(); }
};
beforeEach(() => {
  目录 = mkdtempSync(path.join(tmpdir(), "ent-stat-col-"));
  const 源 = new DatabaseSync(path.resolve("prisma/test.db"), { readOnly: true });
  const ddl = (源.prepare(`SELECT sql FROM sqlite_master WHERE tbl_name = 'CustomerOwnerLog' AND type IN ('table', 'index') AND sql IS NOT NULL ORDER BY type DESC`).all() as { sql: string }[]).map((r) => r.sql);
  源.close();
  const 库 = new DatabaseSync(path.join(目录, "stat.db"));
  for (const s of ddl) 库.exec(s);
  库.exec("ANALYZE");
  库.exec("DELETE FROM sqlite_stat1");
  库.exec("DROP TABLE IF EXISTS sqlite_stat4");
  const 插 = 库.prepare("INSERT INTO sqlite_stat1(tbl, idx, stat) VALUES ('CustomerOwnerLog', ?, ?)");
  for (const [idx, stat] of [["CustomerOwnerLog_customerId_idx", "60000 1"], ["CustomerOwnerLog_customerId_toOwnerId_at_idx", "60000 1 1 1"]]) 插.run(idx, stat);
  库.close();
  return () => rmSync(目录, { recursive: true, force: true });
});

describe("带统计表时新索引不抢走按客户查转让记录的查询", () => {
  it("测试库真有这条索引（schema 与迁移同名）", () => {
    const 库 = new DatabaseSync(path.join(目录, "stat.db"));
    try { expect((库.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND name = ?").all(新索引) as unknown[]).length).toBe(1); } finally { 库.close(); }
    const sql = readFileSync("migrations/20261220110000-customer-owner-log-kind-from-idx.sql", "utf8").replace(/^--.*$/gm, "");
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS "CustomerOwnerLog_kind_fromOwnerId_idx"/);
    expect(sql).not.toMatch(/\b(DROP|DELETE|UPDATE|INSERT|ALTER)\b/);
  });
  it("按客户取转让记录 / 取转入时间排序的子查询仍走 customerId 开头的原索引", () => {
    expect(计划们(`SELECT * FROM "CustomerOwnerLog" WHERE "customerId" = 'c1' ORDER BY "at" DESC`)).not.toContain(新索引);
    expect(计划们(`SELECT max("at") FROM "CustomerOwnerLog" WHERE "customerId" = 'c1' AND "toOwnerId" = 'u1'`)).not.toContain(新索引);
    expect(计划们(`SELECT "customerId", max("at") FROM "CustomerOwnerLog" WHERE "customerId" IN ('a','b','c') AND "toOwnerId" IN ('u1','u2') GROUP BY "customerId"`)).not.toContain(新索引);
  });
  it("条件里的「没有从他转出的离职交接」是按客户相关子查询：同样走 customerId 开头的原索引", () => {
    expect(计划们(`SELECT 1 FROM "CustomerOwnerLog" WHERE "customerId" = 'c1' AND "kind" = 'deactivate' AND "fromOwnerId" = 'u1'`)).not.toContain(新索引);
  });
});
