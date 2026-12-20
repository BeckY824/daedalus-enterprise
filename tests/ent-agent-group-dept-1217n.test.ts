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
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";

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
const 跑 = async (args: Record<string, unknown>, 我 = 老板) => {
  const { TOOLS } = await import("@/lib/agent/tools");
  const { DEFAULT_BUSINESS } = await import("@/lib/business-config");
  const ctx = { userId: 我, userName: "我", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] } as never;
  return (await 以谁的身份(我, () => TOOLS.find((x) => x.name === "query_records")!.run(args, ctx))).data as Record<string, unknown>;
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

type 汇 = { 部门: string; 条数: number; 含下级条数: number }[];
const 汇表 = (d: Record<string, unknown>) => Object.fromEntries(((d.按部门汇总 ?? []) as 汇).map((r) => [r.部门, r]));
const 开规则 = async () => { await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } }); 刷(); };
const 刷 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 分组销售 = { 表: "客户", 条件: [], 分组: "销售负责人" };

describe("1217n 审后修：多级部门 / 停用账号 / 身份范围 / 上级列", () => {
  it("多级部门：小组直属 + 上级含下级；祖先没有直属成员时也列出（直属 0、含下级照算）", async () => {
    await raw.entDept.create({ data: { id: "d_a1", name: "甲一组", parentId: "d_a", sort: 0 } });
    await raw.entMember.updateMany({ where: { deptId: "d_a" }, data: { deptId: "d_a1" } });
    忘掉企业版范围();
    const 表 = 汇表(await 跑(分组销售));
    const 甲 = 期望((i) => i % 2 === 0);
    expect(表["甲一组"]).toMatchObject({ 条数: 甲, 含下级条数: 甲 });
    expect(表["甲战队"]).toMatchObject({ 条数: 0, 含下级条数: 甲 });
  });
  it("停用账号名下的客户单独归「（已停用账号）」，不混进「（无部门）」或原部门", async () => {
    await raw.user.update({ where: { id: 编(3) }, data: { active: false } });
    刷();
    const d = await 跑(分组销售);
    const 表 = 汇表(d);
    expect(表["（已停用账号）"].条数).toBe(4);
    expect(表["（无部门）"]).toBeUndefined();
    expect(表["乙战队"].条数).toBe(期望((i) => i % 2 === 1) - 4);
    expect(Object.values(表).reduce((a, r) => a + r.条数, 0)).toBe(d.总数);
    expect(String(d.部门汇总说明)).toContain("当前部门");
  });
  it("教练有名单：名单外的实线下属所在祖先部门名不出现", async () => {
    await raw.entDept.create({ data: { id: "d_a1", name: "甲一组", parentId: "d_a", sort: 0 } });
    await raw.entDept.create({ data: { id: "d_b1", name: "乙一组", parentId: "d_b", sort: 0 } });
    await raw.user.create({ data: { id: "gd_coach", email: "gd_coach@x.com", name: "教", password: "x", role: "SALES", active: true } });
    await raw.entMember.create({ data: { userId: "gd_coach", bizRole: "coach" } });
    await raw.entMember.update({ where: { userId: 编(0) }, data: { deptId: "d_a1" } });
    await raw.entMember.update({ where: { userId: 编(1) }, data: { deptId: "d_b1", managerId: "gd_coach" } }); // 实线下属但不在名单
    await raw.setting.createMany({ data: [{ key: 教练范围开关key, value: "true" }, { key: 教练范围名单key, value: JSON.stringify({ gd_coach: [编(0)] }) }] });
    刷();
    const 表 = 汇表(await 跑(分组销售, "gd_coach"));
    expect(JSON.stringify(表)).not.toContain("乙");
    expect(表["甲一组"].条数).toBe(1);
  });
  it("销售管理：范围内看得到的部门才补祖先；上级部门（范围外）不出名", async () => {
    await raw.entDept.create({ data: { id: "d_a1", name: "甲一组", parentId: "d_a", sort: 0 } });
    await raw.user.create({ data: { id: "gd_mgr", email: "gd_mgr@x.com", name: "管", password: "x", role: "SALES", active: true } });
    await raw.entMember.create({ data: { userId: "gd_mgr", bizRole: "sales_mgr", deptId: "d_a1" } });
    await raw.entMember.updateMany({ where: { userId: { in: [编(0), 编(2)] } }, data: { deptId: "d_a1", managerId: "gd_mgr" } });
    await 开规则();
    const 表 = 汇表(await 跑(分组销售, "gd_mgr"));
    expect(Object.keys(表)).toEqual(["甲一组"]);
    expect(表["甲一组"].条数).toBe(1 + 3);
  });
  it("销售：只有自己，部门汇总只含自己所在部门", async () => {
    await 开规则();
    const 表 = 汇表(await 跑(分组销售, 编(5)));
    expect(Object.keys(表)).toEqual(["乙战队"]);
    expect(表["乙战队"].条数).toBe(6);
  });
  it("纯教练：名单外的人一律「（名单外）」，不出名单外的部门名；按上级列分组不做部门汇总", async () => {
    await raw.user.create({ data: { id: "gd_coach", email: "gd_coach@x.com", name: "教", password: "x", role: "SALES", active: true } });
    await raw.entMember.create({ data: { userId: "gd_coach", bizRole: "coach" } });
    await raw.setting.createMany({ data: [{ key: 教练范围开关key, value: "true" }, { key: 教练范围名单key, value: JSON.stringify({ gd_coach: [编(0), 编(2)] }) }] });
    await raw.entMember.update({ where: { userId: 编(0) }, data: { managerId: 编(1) } });
    await raw.customer.updateMany({ where: { salesOwnerId: 编(0) }, data: { channelOwnerId: 编(1) } }); // 渠道负责人在名单外（乙战队）
    刷();
    const 表 = 汇表(await 跑({ 表: "客户", 条件: [], 分组: "渠道负责人" }, "gd_coach"));
    expect(表["（名单外）"].条数).toBe(1);
    expect(JSON.stringify(表)).not.toContain("乙战队");
    const 按负责人 = 汇表(await 跑(分组销售, "gd_coach"));
    expect(Object.keys(按负责人)).toEqual(["甲战队"]);
    const 上级 = await 跑({ 表: "组织成员", 条件: [], 分组: "直属上级" }, "gd_coach");
    expect(上级.按部门汇总).toBeUndefined();
    expect(JSON.stringify(上级)).not.toContain("乙战队");
  });
  it("按人分组：说明与部门汇总排在分组前面，额外可见也在分组前面", async () => {
    const d = await 跑({ 表: "客户", 条件: [], 分组: "销售负责人" });
    const 键 = Object.keys(d);
    expect(键.indexOf("按部门汇总")).toBeLessThan(键.indexOf("分组"));
    expect(键.indexOf("部门汇总说明")).toBeLessThan(键.indexOf("分组"));
    const { 分组人数上限 } = await import("@/lib/agent/group-dept");
    expect(分组人数上限).toBe(200);
  });
  it("非人型列分组且组数 > 20：真截断，带「分组被截断」，summary 写「前 20 组（共 M 组）」", async () => {
    const { TOOLS } = await import("@/lib/agent/tools");
    const { DEFAULT_BUSINESS } = await import("@/lib/business-config");
    const ctx = { userId: 老板, userName: "我", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] } as never;
    const r = await 以谁的身份(老板, () => TOOLS.find((x) => x.name === "query_records")!.run({ 表: "客户", 条件: [], 分组: "姓名" }, ctx));
    const d = r.data as Record<string, unknown>;
    const 总组数 = (期望(() => true));
    expect(d.分组被截断).toBeDefined();
    expect((d.分组 as unknown[]).length).toBe(20);
    expect(r.summary).toContain(`前 20 组（共 ${总组数} 组）`);
    const 键 = Object.keys(d);
    expect(键.indexOf("分组被截断")).toBeLessThan(键.indexOf("分组"));
  });
});
