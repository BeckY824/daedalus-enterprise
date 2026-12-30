/**
 * T-1309：设置 › 操作日志（销售管理）的费用字段改动只按 action 查，一条记录都没有时翻完整张 AuditLog。
 * 收下实际跑的 SQL 看查询计划：必须走 (entity, entityId) 索引；结果仍是最新的几条、次序不变。数据全编，时钟固定注入。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
process.env.CRM_ENTERPRISE = "1";
process.env.CRM_READ_POOL = "0";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const 收 = vi.hoisted(() => ({ sql: [] as string[] }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient({ log: [{ emit: "event", level: "query" }] });
  raw.$on("query", (e) => 收.sql.push(e.query));
  return { prisma: 加上限定(raw as never), defaultClient: raw };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 加费用字段 } from "@/packs/finance/lib/fee-fields-admin";
import { 费用值动作, 读可见费用日志页带扫到 } from "@/packs/finance/lib/fee-values";

const 固定 = new Date(1_700_000_000_000); // 注入的固定时钟
const 造人 = async (key: string, role: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null, deptId: null } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
let 销管: Awaited<ReturnType<typeof 造人>>, 项目: string, 字段: string;

beforeAll(async () => {
  await resetDb();
  const 管理 = await 造人("adm", "ADMIN", "director");
  销管 = await 造人("mgr", "SALES", "sales_mgr");
  await setSetting("business", { projectMode: true });
  await 写能力开关("finance-mgmt", true);
  invalidateSettingsCache();
  const c = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销管.id } })).id;
  项目 = (await prisma.project.create({ data: { name: "编造订单甲", customerId: c, ownerId: 销管.id, creatorId: 销管.id, amount: 10, phase: "订单", node: "合同签订", currency: "CNY" } as never })).id;
  const r = await 以谁的身份(管理.id, () => 加费用字段(管理, { name: "物流费用", fillRoles: ["sales_mgr"] }, 固定));
  if (!r.ok) throw new Error(r.error);
  字段 = r.id;
  忘掉企业版范围();
});
afterAll(async () => { await 写能力开关("finance-mgmt", undefined); await prisma.$disconnect(); });

/** 跑一次，回结果和这次查 AuditLog 的每条查询计划 */
async function 查(截止?: { at: Date; id: string }) {
  收.sql.length = 0;
  const r = await 以谁的身份(销管.id, () => 读可见费用日志页带扫到(销管, [销管.id], 200, 截止));
  await new Promise((ok) => setTimeout(ok, 100));
  const 库 = new DatabaseSync(path.resolve("prisma/test.db"), { readOnly: true });
  try {
    const 计划 = 收.sql.filter((s) => /^\s*SELECT\b/i.test(s) && /FROM\s+`main`\.`AuditLog`/i.test(s))
      .map((s) => (库.prepare(`EXPLAIN QUERY PLAN ${s}`).all() as { detail: string }[]).map((x) => x.detail).filter((d) => d.includes("AuditLog")).join("；"));
    return { r, 计划 };
  } finally { 库.close(); }
}
const 走索引 = (计划: string[]) => {
  expect(计划.length).toBeGreaterThan(0);
  for (const p of 计划) expect(p).toMatch(/USING INDEX AuditLog_entity_entityId_idx \(entity=\?/);
};

describe("销售管理看费用字段改动不翻整张日志表", () => {
  it("一条费用记录都没有：空，走索引", async () => {
    const { r, 计划 } = await 查();
    expect(r.行们).toEqual([]);
    走索引(计划);
  });

  it("超过 200 条：仍是最新 200 条、次序不变；往更早取也走索引", async () => {
    await prisma.auditLog.createMany({ data: Array.from({ length: 210 }, (_, i) => ({ userId: 销管.id, userName: "x", action: 费用值动作, entity: "Project", entityId: 项目, at: new Date(固定.getTime() - i * 1000), summary: `费${i}`, detail: JSON.stringify({ 字段Id: 字段 }) })) });
    const 首 = await 查();
    expect(首.r.行们.map((x) => x.summary)).toEqual(Array.from({ length: 200 }, (_, i) => `费${i}`));
    走索引(首.计划);
    const 末 = 首.r.行们[199];
    const 更早 = await 查({ at: 末.at, id: 末.id });
    expect(更早.r.行们.map((x) => x.summary)).toEqual(Array.from({ length: 10 }, (_, i) => `费${200 + i}`));
    走索引(更早.计划);
  });
});
