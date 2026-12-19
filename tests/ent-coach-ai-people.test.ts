/**
 * T-0528 首页 AI 人员 / 部门类查询对设了名单的销售教练收窄（coach-people.ts）。拷出来的一份库、显式单连接。
 * 覆盖：list_users / 同事表 / 组织成员表 / find_person 只出名单内 + 自己；部门含下级、业务角色整词匹配（只对纯教练）；
 * 兼别的角色的教练不收窄（并集）；名单为空只出自己；开关关着不收窄；指定负责人不列名单外姓名；直属 / 虚线上级在名单外显示「—」；改写后的查询说明仍带角色条件。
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

const 人 = { 老板: "ca_boss", 纯教练: "ca_coach", 兼总管: "ca_cd", 甲: "ca_a", 乙: "ca_b", 丙: "ca_c", 丁: "ca_d", 非销售: "ca_ops", 兼管理: "ca_cm" } as const;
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
    { userId: 人.兼管理, bizRole: "coach,sales_mgr", deptId: "d_wm" },
    { userId: 人.甲, bizRole: "sales_mgr", deptId: "d_wm" },
    { userId: 人.乙, bizRole: "sales", deptId: "d_wm1", managerId: 人.丙, dottedManagerId: 人.甲 },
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
    expect(await 跑("老板", "query_records", { 表: "组织成员", 条件: [], 只计数: true })).toContain('"总数":9');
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
  it("非教练按部门筛含下级（T-0530）：总管理问外贸事业部 = 甲、兼管理、乙、非销售 4 人", async () => {
    const r = await 跑("老板", "query_records", { 表: "组织成员", 条件: [{ 字段: "部门", 运算: "等于", 值: "外贸事业部" }], 只计数: true });
    expect(r).toContain('"总数":4');
  });
});

describe("T-0528 审后修", () => {
  it("兼销售管理的教练（coach,sales_mgr）不收窄：list_users 看得到名单外同事；按部门筛含下级（T-0530）", async () => {
    await 设名单({ 兼管理: ["甲"] });
    const r = await 跑("兼管理", "list_users", {});
    for (const x of ["甲", "乙", "丙", "丁"]) expect(r).toContain(`"${x}"`);
    const 部 = await 跑("兼管理", "query_records", { 表: "组织成员", 条件: [{ 字段: "部门", 运算: "等于", 值: "外贸事业部" }], 只计数: true });
    expect(部).toContain('"总数":4'); // 含下级小组：甲 + 兼管理 + 乙 + 非销售
  });
  it("名单为空：只出自己", async () => {
    await 设名单({});
    const r = await 跑("纯教练", "list_users", {});
    expect(r).toContain('"纯教练"');
    for (const x of ["甲", "乙", "丙", "丁"]) expect(r).not.toContain(`"${x}"`);
  });
  it("开关关着不收窄", async () => {
    await 设名单({ 纯教练: ["甲"] });
    await 存(教练范围开关key, false);
    const r = await 跑("纯教练", "list_users", {});
    for (const x of ["甲", "乙", "丙", "丁"]) expect(r).toContain(`"${x}"`);
  });
  it("指定负责人：名单外的人当不存在，重名 / 模糊不列名单外姓名", async () => {
    await 设名单({ 纯教练: ["甲"] });
    await raw.user.create({ data: { id: "ca_a2", email: "ca_a2@x.com", name: "乙二", password: "x", role: "SALES", active: true } });
    const { 指定负责人 } = await import("@/lib/agent/metric-parts");
    const spec = { metric: "contract_amount" } as never;
    const 外 = await 以谁的身份(人.纯教练, () => 指定负责人({ 负责人: "乙" }, spec, 人.纯教练));
    expect(JSON.stringify(外)).not.toContain("乙二");
    expect(JSON.stringify(外.回)).toContain("没有叫");
    const 内 = await 以谁的身份(人.纯教练, () => 指定负责人({ 负责人: "甲" }, spec, 人.纯教练));
    expect(内.负责人名).toBe("甲");
  });
  it("组织成员表直属 / 虚线上级：上级在名单外显示「—」，名单内显示姓名", async () => {
    await 设名单({ 纯教练: ["甲", "乙"] });
    const r = await 跑("纯教练", "query_records", { 表: "组织成员", 条件: [{ 字段: "成员", 运算: "等于", 值: "乙" }], 取: 5 });
    expect(r).not.toContain("丙");
    expect(r).toContain("甲"); // 虚线上级在名单内
    expect(r).toContain("（不在你能看的范围）"); // 直属上级（丙）在名单外（T-0617 审修：原「—」模型会说成没有上级）
    const 全 = await 跑("老板", "query_records", { 表: "组织成员", 条件: [{ 字段: "成员", 运算: "等于", 值: "乙" }], 取: 5 });
    expect(全).toContain("丙");
  });
  it("拆出角色条件后「查询」说明仍带角色条件", async () => {
    await 设名单({ 纯教练: ["甲", "乙"] });
    const r = await 跑("纯教练", "query_records", { 表: "组织成员", 条件: [{ 字段: "业务角色", 运算: "等于", 值: "销售管理" }], 取: 5 });
    expect(r).toContain("业务角色");
  });
});

describe("1217n 系统角色 ADMIN + 业务角色只有 coach 的教练（逐人 id 名单、无部门项）：同事名录照样收窄", () => {
  beforeEach(async () => {
    await raw.user.update({ where: { id: 人.纯教练 }, data: { role: "ADMIN" } });
    await 设名单({ 纯教练: ["甲", "乙", "丙", "丁"] });
  });
  it("list_users / 同事 / 组织成员：名单外的非销售不出现", async () => {
    expect(await 跑("纯教练", "list_users", {})).not.toContain("非销售");
    for (const 表 of ["同事", "组织成员"]) expect(await 跑("纯教练", "query_records", { 表, 条件: [], 取: 50 }), 表).not.toContain("非销售");
    expect(await 跑("纯教练", "query_records", { 表: "同事", 条件: [], 只计数: true })).toContain('"总数":5');
  });
});

describe("T-0530 所有角色：部门含下级小组、业务角色按逗号串整词匹配", () => {
  // 外贸事业部 > 外贸一组 > 外贸一组A（3 层）；一人多角色「sales,sales_mgr」放在第 3 层
  beforeEach(async () => {
    await raw.entDept.create({ data: { id: "d_wm1a", name: "外贸一组A", parentId: "d_wm1", sort: 0 } });
    await raw.user.create({ data: { id: "ca_multi", email: "ca_multi@x.com", name: "多角色", password: "x", role: "SALES", active: true } });
    await raw.entMember.create({ data: { userId: "ca_multi", bizRole: "sales,sales_mgr", deptId: "d_wm1a" } });
    await raw.entMember.update({ where: { userId: 人.老板 }, data: { bizRole: "director,admin" } });
    忘掉企业版范围();
  });
  const 问 = (谁: 谁, 条件: unknown[]) => 跑(谁, "query_records", { 表: "组织成员", 条件, 取: 50 });
  const 部 = { 字段: "部门", 运算: "等于", 值: "外贸事业部" };
  const 数 = async (谁: 谁, 条件: unknown[]) => JSON.parse(await 跑(谁, "query_records", { 表: "组织成员", 条件, 只计数: true })).总数 as number;
  it("总管理（director）：部门含 3 层下级 5 人；销售管理 3 人（含多角色）；销售 4 人", async () => {
    expect(await 数("老板", [部])).toBe(5);
    expect(await 数("老板", [部, { 字段: "业务角色", 运算: "等于", 值: "销售管理" }])).toBe(3);
    expect(await 数("老板", [{ 字段: "业务角色", 运算: "等于", 值: "销售" }])).toBe(4); // 乙、丙、丁、多角色
    expect(await 问("老板", [{ 字段: "业务角色", 运算: "等于", 值: "销售管理" }])).toContain("多角色");
  });
  it("销售管理（甲，sales_mgr）：同样按部门含下级、角色整词匹配，可见范围外的不出现", async () => {
    const n = await 数("甲", [部]);
    const r = await 问("甲", [部]);
    expect(n).toBeGreaterThan(0);
    expect(r).not.toContain('"成员":"丙"'); // 内贸一组不在外贸事业部下（丙只作乙的直属上级名出现）
    // T-0618：销售管理只见本人 + 下属，部门里不在他名下链上的人（3 层下级「多角色」）不再出现；部门含下级本身不变
    expect(r).toContain('"成员":"乙"');
    expect(r).not.toContain("多角色");
  });
  it("兼销售管理的教练（不收窄）：同上", async () => {
    expect(await 数("兼管理", [部])).toBe(5);
    expect(await 问("兼管理", [{ 字段: "业务角色", 运算: "等于", 值: "销售" }])).toContain("多角色");
  });
  it("纯教练名单内的多角色人：销售管理问法照样答到，名单外的不出现", async () => {
    await 存(教练范围名单key, { [人.纯教练]: ["ca_multi"] });
    const r = await 问("纯教练", [部]);
    expect(r).toContain("多角色"); expect(r).not.toContain('"成员":"乙"'); expect(r).not.toContain('"成员":"甲"');
  });
});
