/**
 * 1220A T-0453 第二步：客户详情疑似重复名键缓存的指纹 / 增量取行走索引（迁移 20261220100000）。
 * c2 实测客户详情 GET p95 963 ms，上班时每次记跟进都让指纹变、下一次进详情付一遍指纹 + 增量；正式库副本 8.6 万客户实测：指纹 18 → 12 ms、增量 6 → 0 ms。
 * 这里钉查询计划（不钉毫秒）：指纹里的 max(updatedAt) 不整表扫、增量按 updatedAt 走索引；另钉：不加 (deletedAt, name) 索引（带统计表时会带歪别的查询，见下）。
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 指纹SQL, 增量SQL } from "@/lib/enterprise/dupe-groups";

beforeEach(async () => { await resetDb(); });

const 计划 = async (sql: string, ...值: unknown[]) => (await prisma.$queryRawUnsafe<{ detail: string }[]>(`EXPLAIN QUERY PLAN ${sql}`, ...值)).map((r) => r.detail);

describe("疑似重复指纹走索引", () => {
  it("指纹：max(updatedAt) 走 updatedAt 索引（客户数那句没有专用索引，不钉）", async () => {
    const 行 = await 计划(指纹SQL);
    const 客户行 = 行.filter((x) => /\bCustomer\b/.test(x));
    expect(客户行.join("\n")).toMatch(/Customer_updatedAt_idx/);
    for (const x of 客户行) expect(x, 行.join("\n")).not.toMatch(/^SCAN Customer( |$)/);
  });
  it("增量取行：updatedAt >= ? 走 updatedAt 索引", async () => {
    const 行 = await 计划(`${增量SQL} LIMIT 2001`, new Date(0));
    expect(行.join("\n")).toMatch(/SEARCH c USING INDEX Customer_updatedAt_idx/);
  });
  it("迁移幂等、与 schema 同名", () => {
    const sql = readFileSync("migrations/20261220100000-ent-customer-fingerprint-idx.sql", "utf8").replace(/^--.*$/gm, "");
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS "Customer_updatedAt_idx"/);
    expect(sql).not.toMatch(/deletedAt_name/); // 带统计表的正式库会优先挑它、拖慢别的 deletedAt IS NULL 查询（T-0453 审查），不建
    expect(sql).not.toMatch(/\b(DROP|DELETE|UPDATE|INSERT|ALTER)\b/);
  });
});

/**
 * 正式库有 sqlite_stat1（ANALYZE 过）、测试库没有：新建的索引在统计表里没有行（上次 ANALYZE 之后才建），
 * SQLite 对它按默认估计（以为等值能筛到很少行），而旧索引按统计里 deletedAt 每个值约 435 行（8.7 万行）估，
 * 于是别的 deletedAt IS NULL 查询优先挑到 Customer_deletedAt_name_idx：客户列表首页（按建档倒序取 20）、
 * deletedAt IS NULL AND id IN (...)、AND custStatus = ? 在正式库副本实测 0 → 62 / 64 / 58 ms（T-0453 审查）。
 * 这里按测试库真实的 Customer 表和索引建一份临时库，写进仿正式库的统计行（8.7 万行造数库 ANALYZE 读出的形状，不含 stat4，
 * 没有 Customer_deletedAt_name_idx 那一行），重开连接后看查询计划。
 */
describe("带统计表时别的 deletedAt IS NULL 查询不被带歪", () => {
  const 统计: [string | null, string][] = [
    ["Customer_phoneKey2_idx", "87000 1"],
    ["Customer_updatedAt_idx", "87000 1"],
    ["Customer_lastFollowAt_createdAt_id_idx", "87000 2 1 1"],
    ["Customer_referrerCustomerId_deletedAt_createdAt_idx", "87000 290 174 1"],
    ["Customer_salesOwnerId_deletedAt_createdAt_id_idx", "87000 4350 396 1 1"],
    ["Customer_deletedAt_createdAt_id_idx", "87000 435 1 1"],
    ["Customer_deletedAt_idx", "87000 435"],
    ["Customer_custStatus_idx", "87000 21750"],
    ["Customer_createdAt_id_idx", "87000 1 1"],
    ["Customer_followStatus_idx", "87000 14500"],
    ["Customer_decisionStatus_idx", "87000 87000"],
    ["Customer_attributionCustomerId_idx", "87000 87000"],
    ["Customer_referrerCustomerId_idx", "87000 290"],
    ["Customer_channelId_idx", "87000 87000"],
    ["Customer_channelOwnerId_idx", "87000 87000"],
    ["Customer_poolPrevOwnerId_idx", "87000 87000"],
    ["Customer_salesOwnerId_idx", "87000 4350"],
    ["Customer_phone_idx", "87000 1"],
    ["sqlite_autoindex_Customer_1", "87000 1"],
  ];
  let 目录 = "";
  const 计划们 = (sql: string) => {
    const 库 = new DatabaseSync(path.join(目录, "stat.db"));
    try { return (库.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((r) => r.detail).join("\n"); } finally { 库.close(); }
  };
  beforeEach(() => {
    目录 = mkdtempSync(path.join(tmpdir(), "ent-stat-"));
    const 源 = new DatabaseSync(path.resolve("prisma/test.db"), { readOnly: true });
    const ddl = (源.prepare(`SELECT sql FROM sqlite_master WHERE tbl_name = 'Customer' AND type IN ('table', 'index') AND sql IS NOT NULL ORDER BY type DESC`).all() as { sql: string }[]).map((r) => r.sql);
    源.close();
    const 库 = new DatabaseSync(path.join(目录, "stat.db"));
    for (const s of ddl) 库.exec(s);
    库.exec("ANALYZE"); // 只为建出 sqlite_stat1 表；里面的行下一句清掉换成写死的
    库.exec("DELETE FROM sqlite_stat1");
    库.exec("DROP TABLE IF EXISTS sqlite_stat4");
    const 插 = 库.prepare("INSERT INTO sqlite_stat1(tbl, idx, stat) VALUES ('Customer', ?, ?)");
    for (const [idx, stat] of 统计) 插.run(idx, stat);
    库.close(); // 统计只在连接打开时读，后面每句都重开
    return () => rmSync(目录, { recursive: true, force: true });
  });
  it("客户列表首页（deletedAt IS NULL 按建档倒序取 20）不用 Customer_deletedAt_name_idx", () => {
    const 计 = 计划们(`SELECT * FROM "Customer" WHERE "deletedAt" IS NULL ORDER BY "createdAt" DESC, "id" DESC LIMIT 20`);
    expect(计).not.toMatch(/Customer_deletedAt_name_idx/);
  });
  it("deletedAt IS NULL AND id IN (30 个) 不用 Customer_deletedAt_name_idx", () => {
    const ids = Array.from({ length: 30 }, (_, i) => `'id${i}'`).join(",");
    const 计 = 计划们(`SELECT * FROM "Customer" WHERE "deletedAt" IS NULL AND "id" IN (${ids})`);
    expect(计).not.toMatch(/Customer_deletedAt_name_idx/);
  });
  it("deletedAt IS NULL AND custStatus = ? 不用 Customer_deletedAt_name_idx", () => {
    const 计 = 计划们(`SELECT count(*) FROM "Customer" WHERE "deletedAt" IS NULL AND "custStatus" = 'x'`);
    expect(计).not.toMatch(/Customer_deletedAt_name_idx/);
  });
});
