/**
 * 1217n 首页 AI 按负责人分组只回前 20 位、按部门 / 战队汇总少算：分组结果必须带全部（或说清被截断），并附按部门汇总。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-group-dept-1217n-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";

const 老板 = "gd_boss";
const 人数 = 25;
const 编 = (i: number) => `gd_s${String(i).padStart(2, "0")}`;
beforeAll(() => { process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL; }, 60_000);
afterAll(async () => { delete process.env.CRM_ENTERPRISE; 忘掉企业版范围(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });
beforeEach(async () => {
  for (const t of ["Setting", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["CustomerPool", "Contact", "Project", "Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: "老板", password: "x", role: "ADMIN", active: true } });
  await raw.entDept.create({ data: { id: "d_a", name: "甲战队", parentId: null, sort: 0 } });
  await raw.entDept.create({ data: { id: "d_b", name: "乙战队", parentId: null, sort: 1 } });
  await raw.entMember.create({ data: { userId: 老板, bizRole: "director" } });
  let 序 = 0;
  for (let i = 0; i < 人数; i++) {
    await raw.user.create({ data: { id: 编(i), email: `${编(i)}@x.com`, name: `销${String(i).padStart(2, "0")}`, password: "x", role: "SALES", active: true } });
    await raw.entMember.create({ data: { userId: 编(i), bizRole: "sales", deptId: i % 2 ? "d_b" : "d_a" } });
    // 第 i 位名下 i+1 个客户：前 20 位之后的人也有客户
    for (let k = 0; k <= i; k++) await raw.customer.create({ data: { name: `客${++序}`, phone: `1380000${String(序).padStart(4, "0")}`, salesOwnerId: 编(i) } });
  }
  忘掉企业版范围();
});
const 跑 = async (args: Record<string, unknown>) => {
  const { TOOLS } = await import("@/lib/agent/tools");
  const { DEFAULT_BUSINESS } = await import("@/lib/business-config");
  const ctx = { userId: 老板, userName: "老板", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] } as never;
  return (await 以谁的身份(老板, () => TOOLS.find((x) => x.name === "query_records")!.run(args, ctx))).data as Record<string, unknown>;
};
const 期望 = (谁: (i: number) => boolean) => { let n = 0; for (let i = 0; i < 人数; i++) if (谁(i)) n += i + 1; return n; };

describe("1217n 按负责人分组不被前 20 位截断；按部门汇总等于实际数", () => {
  it("分组行覆盖全部 25 位负责人，条数相加 = 总数", async () => {
    const d = await 跑({ 表: "客户", 条件: [], 分组: "销售负责人" });
    const 行 = d.分组 as { 条数: number }[];
    expect(行.length).toBe(人数);
    expect(行.reduce((a, r) => a + r.条数, 0)).toBe(d.总数);
  });
  it("带「按部门汇总」：各战队客户数 = 范围内实际数", async () => {
    const d = await 跑({ 表: "客户", 条件: [], 分组: "销售负责人" });
    const 汇 = Object.fromEntries((d.按部门汇总 as { 部门: string; 条数: number }[]).map((r) => [r.部门, r.条数]));
    expect(汇["甲战队"]).toBe(期望((i) => i % 2 === 0));
    expect(汇["乙战队"]).toBe(期望((i) => i % 2 === 1));
  });
});
