/**
 * 1220A T-0453 第二步：客户详情疑似重复名键缓存的指纹 / 增量取行走索引（迁移 20261220100000）。
 * c2 实测客户详情 GET p95 963 ms，上班时每次记跟进都让指纹变、下一次进详情付一遍指纹 + 增量；8.6 万客户本机量：指纹 63 → 8 ms、增量 15 → 0 ms。
 * 这里钉查询计划（不钉毫秒）：指纹里的 max(updatedAt) 不整表扫、客户数用覆盖索引、增量按 updatedAt 走索引。
 */
import { describe, it, expect, beforeEach } from "vitest";
import { readFileSync } from "node:fs";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 指纹SQL, 增量SQL } from "@/lib/enterprise/dupe-groups";

beforeEach(async () => { await resetDb(); });

const 计划 = async (sql: string, ...值: unknown[]) => (await prisma.$queryRawUnsafe<{ detail: string }[]>(`EXPLAIN QUERY PLAN ${sql}`, ...值)).map((r) => r.detail);

describe("疑似重复指纹走索引", () => {
  it("指纹：客户数走覆盖索引、max(updatedAt) 走 updatedAt 索引，Customer 没有整表 SCAN", async () => {
    const 行 = await 计划(指纹SQL);
    const 客户行 = 行.filter((x) => /\bCustomer\b/.test(x));
    expect(客户行.join("\n")).toMatch(/COVERING INDEX Customer_deletedAt_name_idx/);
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
    expect(sql).toMatch(/CREATE INDEX IF NOT EXISTS "Customer_deletedAt_name_idx"/);
    expect(sql).not.toMatch(/\b(DROP|DELETE|UPDATE|INSERT|ALTER)\b/);
  });
});
