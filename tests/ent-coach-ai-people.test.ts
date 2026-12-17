/**
 * 6.3 教练范围收窄：数据层（限定钩子）+ 设置动作。拷出来的一份库、显式单连接。
 * 纯教练 / 兼销售的教练 / 系统管理员各一遍：列表、计数不漏、直链（findUnique）、搜索、联系人、公海、自己入组、切换视图（按被看的人算）、
 * 开关关 = 看全部、空名单 = 看全部、被设的人变了立刻生效、设置动作的权限与审计、AI 汇总（数字只算范围内）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-ai-people-"));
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
import { invalidateSettingsCache } from "@/lib/settings";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";

const 人 = { 老板: "ca_boss", 纯教练: "ca_coach", 兼总管: "ca_cd", 甲: "ca_a", 乙: "ca_b", 丙: "ca_c", 丁: "ca_d", 非销售: "ca_ops" } as const;
type 谁 = keyof typeof 人;
const 存 = async (key: string, v: unknown) => { await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } }); invalidateSettingsCache(); 忘掉企业版范围(); };
const 设名单 = (m: Record<string, string[]>) => 存(教练范围名单key, Object.fromEntries(Object.entries(m).map(([k, v]) => [人[k as 谁], v.map((x) => 人[x as 谁])])));

async function 建() {
  for (const t of ["Setting", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["CustomerPool", "Contact", "Project", "Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: "SALES", active: true } });
  // 外贸事业部（根）> 外贸一组；内贸事业部（根）> 内贸一组。甲在外贸事业部本部，乙在外贸一组，丙在内贸一组，丁无部门，非销售在外贸一组
  const 部 = async (id: string, name: string, parentId: string | null) => raw.entDept.create({ data: { id, name, parentId, sort: 0 } });
  await 部("d_wm", "外贸事业部", null); await 部("d_wm1", "外贸一组", "d_wm"); await 部("d_nm", "内贸事业部", null); await 部("d_nm1", "内贸一组", "d_nm");
  await raw.entMember.createMany({ data: [
    { userId: 人.老板, bizRole: "director" },
    { userId: 人.纯教练, bizRole: "coach" },
    { userId: 人.兼总管, bizRole: "coach,director" },
    { userId: 人.甲, bizRole: "sales_mgr", deptId: "d_wm" },
    { userId: 人.乙, bizRole: "sales", deptId: "d_wm1" },
    { userId: 人.丙, bizRole: "sales", deptId: "d_nm1" },
    { userId: 人.丁, bizRole: "sales" },
    { userId: 人.非销售, bizRole: "project_ops", deptId: "d_wm1" },
  ] });
  忘掉企业版范围();
}

beforeAll(() => { process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL; }, 60_000);
beforeEach(async () => { await 建(); await 存(教练范围开关key, true); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const 跑 = async (谁: 谁, name: string, args: Record<string, unknown>) => {
  const { TOOLS } = await import("@/lib/agent/tools");
  const { DEFAULT_BUSINESS } = await import("@/lib/business-config");
  const ctx = { userId: 人[谁], userName: 谁, b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] } as never;
  return JSON.stringify((await 以谁的身份(人[谁], () => TOOLS.find((x) => x.name === name)!.run(args, ctx))).data);
};
const 名单外 = ["乙", "丙", "丁"].map((x) => `"${x}"`);

describe("T-0528 收窄中的教练：人员类工具只出名单内的人", () => {
  beforeEach(async () => { await 设名单({ 纯教练: ["甲"] }); });
  it("list_users：只有名单里的人 + 自己", async () => {
    const r = await 跑("纯教练", "list_users", {});
    expect(r).toContain('"甲"'); expect(r).toContain('"纯教练"');
    for (const x of 名单外) expect(r).not.toContain(x);
  });
  it("query_records 同事表 / 组织成员表：名单外的不出姓名；计数也只算名单内", async () => {
    for (const 表 of ["同事", "组织成员"]) {
      const r = await 跑("纯教练", "query_records", { 表, 条件: [], 取: 50 });
      expect(r).toContain("甲");
      for (const x of 名单外) expect(r, 表).not.toContain(x);
    }
    expect(await 跑("纯教练", "query_records", { 表: "同事", 条件: [], 只计数: true })).toContain('"总数":2');
  });
  it("find_person：按名字找名单外的同事找不到，名单内的找得到", async () => {
    expect(await 跑("纯教练", "find_person", { name: "乙" })).not.toContain('"乙"');
    expect(await 跑("纯教练", "find_person", { name: "甲" })).toContain("甲");
  });
  it("非教练行为不变：总管理看到全部人；兼总管理的教练不收窄", async () => {
    for (const 谁 of ["老板", "兼总管"] as const) {
      const r = await 跑(谁, "list_users", {});
      for (const x of ["甲", "乙", "丙", "丁"]) expect(r, 谁).toContain(`"${x}"`);
    }
    expect(await 跑("老板", "query_records", { 表: "组织成员", 条件: [], 只计数: true })).toContain('"总数":8');
  });
});

describe("T-0528 部门类问法：名单内的部门成员能答对", () => {
  beforeEach(async () => { await 设名单({ 纯教练: ["甲", "乙"] }); });
  it("外贸事业部（乙在下级小组）：含下级 = 2 人（甲、乙），不含名单外的非销售", async () => {
    const r = await 跑("纯教练", "query_records", { 表: "组织成员", 条件: [{ 字段: "部门", 运算: "等于", 值: "外贸事业部" }], 取: 50 });
    expect(r).toContain("甲"); expect(r).toContain("乙"); expect(r).not.toContain("非销售");
    expect(await 跑("纯教练", "query_records", { 表: "组织成员", 条件: [{ 字段: "部门", 运算: "等于", 值: "外贸事业部" }], 只计数: true })).toContain('"总数":2');
  });
  it("内贸事业部：名单里没有人 = 0，不露丙", async () => {
    const r = await 跑("纯教练", "query_records", { 表: "组织成员", 条件: [{ 字段: "部门", 运算: "等于", 值: "内贸事业部" }], 取: 50 });
    expect(r).not.toContain("丙"); expect(r).toContain('"总数":0');
  });
  it("外贸事业部销售管理：业务角色写中文或英文键都对上甲（库里是整串）", async () => {
    for (const 值 of ["销售管理", "sales_mgr", "销售负责人"]) {
      const r = await 跑("纯教练", "query_records", { 表: "组织成员", 条件: [{ 字段: "部门", 运算: "等于", 值: "外贸事业部" }, { 字段: "业务角色", 运算: "等于", 值 }], 取: 50 });
      expect(r, 值).toContain("甲"); expect(r, 值).not.toContain("乙");
    }
  });
  it("非教练按部门筛仍是直属（行为不变）：总管理问外贸事业部只出甲", async () => {
    const r = await 跑("老板", "query_records", { 表: "组织成员", 条件: [{ 字段: "部门", 运算: "等于", 值: "外贸事业部" }], 只计数: true });
    expect(r).toContain('"总数":1');
  });
});
