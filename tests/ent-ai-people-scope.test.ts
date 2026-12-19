/**
 * T-0617 / T-0618 首页 AI 成员名册：企业版不给系统权限档、角色包含整词；销售管理只见本人 + 下属。拷出来的一份库、显式单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-ai-people-scope-"));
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


const 人 = {
  总管: "ap_dir", 条线: "ap_line", 只读: "ap_ro", 销管: "ap_sm", 下实: "ap_s1", 下虚: "ap_s2", 孙: "ap_s3", 小组: "ap_g", 外销: "ap_o1", 外管: "ap_om",
  兼条线: "ap_smline", 兼管理员: "ap_smadm", 渠道: "ap_ch", 市场: "ap_mk", 停用: "ap_off",
} as const;
type 谁 = keyof typeof 人;

async function 建() {
  for (const t of ["Setting", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["CustomerPool", "Contact", "Project", "Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  // 账号权限档故意乱配：销售、销售管理、渠道运营都是 MANAGER（贴 c2：权限档 MANAGER 的有 41 人，不等于业务角色）
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: 名 === "总管" ? "ADMIN" : "MANAGER", active: 名 !== "停用" } });
  const 部 = async (id: string, name: string, parentId: string | null) => raw.entDept.create({ data: { id, name, parentId, sort: 0 } });
  await 部("d_a", "甲事业部", null); await 部("d_a1", "甲一组", "d_a"); await 部("d_b", "乙事业部", null);
  await raw.entMember.createMany({ data: [
    { userId: 人.总管, bizRole: "director" },
    { userId: 人.条线, bizRole: "director", line: "外贸" },
    { userId: 人.只读, bizRole: "admin" },
    { userId: 人.销管, bizRole: "sales_mgr", deptId: "d_a" },
    { userId: 人.下实, bizRole: "sales", deptId: "d_a", managerId: 人.销管 },
    { userId: 人.下虚, bizRole: "sales", deptId: "d_b", dottedManagerId: 人.销管 },
    { userId: 人.孙, bizRole: "sales", deptId: "d_b", managerId: 人.下实 },
    { userId: 人.小组, bizRole: "sales", deptId: "d_a1" }, // 没写直属上级：同部门往上找销售管理 = 销管（下级部门的人）
    { userId: 人.外销, bizRole: "sales", deptId: "d_b" },
    { userId: 人.外管, bizRole: "sales_mgr", deptId: "d_b" },
    { userId: 人.兼条线, bizRole: "sales_mgr,director", line: "外贸", deptId: "d_b" },
    { userId: 人.兼管理员, bizRole: "sales_mgr,admin", deptId: "d_b" },
    { userId: 人.渠道, bizRole: "channel_ops", deptId: "d_b" },
    { userId: 人.市场, bizRole: "marketing_mgr", deptId: "d_b" },
    { userId: 人.停用, bizRole: "sales", deptId: "d_a", managerId: 人.销管 },
  ] });
  忘掉企业版范围();
}

beforeAll(() => { process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL; }, 60_000);
beforeEach(async () => { await 建(); invalidateSettingsCache(); });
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
const 数 = async (谁: 谁, 条件: unknown[], 表 = "组织成员") => JSON.parse(await 跑(谁, "query_records", { 表, 条件, 只计数: true })).总数 as number;
const 角色条件 = (运算: string, 值: unknown) => ({ 字段: "业务角色", 运算, 值 });

describe("T-0617 首页 AI 不把系统权限档当业务角色", () => {
  it("同事表没有系统角色列：按它筛选报错并指路组织成员表的业务角色", async () => {
    const r = await 跑("总管", "query_records", { 表: "同事", 条件: [{ 字段: "角色", 运算: "等于", 值: "SALES" }], 只计数: true });
    expect(r, r).toContain("组织成员");
    expect(r, r).not.toContain("ADMIN / MANAGER / SALES\"");
  });
  it("list_users 不给账号权限档（管理员 / 主管 / 销售），给业务角色中文名", async () => {
    const r = JSON.parse(await 跑("总管", "list_users", {})) as Record<string, unknown>[];
    expect(r.length).toBeGreaterThan(3);
    for (const u of r) { expect(u, JSON.stringify(u)).not.toHaveProperty("角色"); expect(u).toHaveProperty("业务角色"); }
    expect(r.find((u) => u.姓名 === "销管")?.业务角色).toBe("销售管理");
    expect(r.find((u) => u.姓名 === "兼条线")?.业务角色).toBe("总管理、销售管理");
  });
  it("find_person 的团队成员一栏不给账号权限档", async () => {
    const r = await 跑("总管", "find_person", { name: "销管" });
    expect(r, r).toContain("销管"); expect(r, r).toContain("销售管理");
    expect(r, r).not.toContain('"角色"');
  });
  it("业务角色「包含」整词：包含 sales 不命中 sales_mgr / 英文键与中文名都认", async () => {
    // 总管看全组织：整词 sales 的人 = 下实 下虚 孙 小组 外销 停用 = 6（停用也在组织成员里）；含 sales_mgr 的人不算
    expect(await 数("总管", [角色条件("包含", "sales")]), "包含 sales").toBe(6);
    expect(await 数("总管", [角色条件("包含", "销售")]), "包含 销售（别名 = sales）").toBe(6);
    expect(await 数("总管", [角色条件("包含", "sales_mgr")]), "包含 sales_mgr").toBe(4); // 销管 外管 兼条线 兼管理员
    expect(await 数("总管", [角色条件("包含", "销售管理")]), "包含 销售管理").toBe(4);
    expect(await 数("总管", [角色条件("等于", "销售")]), "等于 销售").toBe(6);
  });
  it("人数问题走组织成员表业务角色：权限档全是 MANAGER，数「销售」不是账号数", async () => {
    // 账号权限档 MANAGER 的有 14 个（除总管），业务角色销售只有 6 个
    expect(await 数("总管", [角色条件("等于", "销售")])).toBe(6);
    expect(await 数("总管", [角色条件("属于", ["渠道运营", "市场管理"])])).toBe(2);
  });
});
