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
    { userId: 人.小组, bizRole: "sales", deptId: "d_a1", managerId: 人.孙 }, // 下级部门里的人，挂在孙下面（三层）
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
    // 总管看全组织：整词 sales 的在职人 = 下实 下虚 孙 小组 外销 = 5（停用的不数，T-0617 审修）；含 sales_mgr 的人不算
    expect(await 数("总管", [角色条件("包含", "sales")]), "包含 sales").toBe(5);
    expect(await 数("总管", [角色条件("包含", "销售")]), "包含 销售（别名 = sales）").toBe(5);
    expect(await 数("总管", [角色条件("包含", "sales_mgr")]), "包含 sales_mgr").toBe(4); // 销管 外管 兼条线 兼管理员
    expect(await 数("总管", [角色条件("包含", "销售管理")]), "包含 销售管理").toBe(4);
    expect(await 数("总管", [角色条件("等于", "销售")]), "等于 销售").toBe(5);
  });
  it("人数问题走组织成员表业务角色：权限档全是 MANAGER，数「销售」不是账号数", async () => {
    // 账号权限档 MANAGER 的有 14 个（除总管），业务角色销售在职只有 5 个
    expect(await 数("总管", [角色条件("等于", "销售")])).toBe(5);
    expect(await 数("总管", [角色条件("属于", ["渠道运营", "市场管理"])])).toBe(2);
  });
});

describe("T-0618 首页 AI 成员名册：销售管理只见本人 + 下属", () => {
  const 全 = Object.keys(人).length; // 同事表 15 人（含 1 位停用）
  const 名们 = async (谁: 谁, 表 = "组织成员") => {
    const r = JSON.parse(await 跑(谁, "query_records", { 表, 条件: [], 取: 50 })) as { 结果?: Record<string, unknown>[] };
    return (r.结果 ?? []).map((x) => String(x.成员 ?? x.姓名));
  };
  const 可见 = ["销管", "下实", "下虚", "孙", "小组"]; // 本人、实线下属、虚线下属、下属的下属、三层下属（在下级部门）；停用前挂在他下面的人默认不数，带 含停用 才出现
  it("销售管理问「销售有几个人」：只数范围内的在职销售（边界：恰好 4 个，不是全组织的 5 个）", async () => {
    expect(await 数("销管", [角色条件("等于", "销售")]), "销售").toBe(4);
    expect(await 数("销管", [角色条件("包含", "sales")]), "包含 sales").toBe(4);
    expect(await 数("销管", []), "组织里有多少在职人（含自己）").toBe(可见.length);
    const 他 = await 名们("销管");
    for (const 外 of ["外销", "外管", "总管", "条线", "只读", "兼条线", "兼管理员", "渠道", "市场"]) expect(他, `范围外的 ${外} 不该出现：${他.join("、")}`).not.toContain(外);
    for (const 内 of 可见) expect(他, `范围内的 ${内} 该出现：${他.join("、")}`).toContain(内);
  });
  it("销售管理问范围外同事：同事表、list_users、find_person 都得不到名字", async () => {
    const 同事 = await 名们("销管", "同事");
    expect(同事, 同事.join("、")).not.toContain("外销");
    expect(同事, 同事.join("、")).toContain("孙");
    const 列 = await 跑("销管", "list_users", {});
    expect(列).not.toContain("外销"); expect(列).not.toContain("外管"); expect(列).toContain("下实");
    const 找 = await 跑("销管", "find_person", { name: "外销" });
    expect(找, 找).toContain('"找到":0'); // 结论里会复述被问的名字，所以看条数不看名字
    expect(await 跑("销管", "find_person", { name: "孙" })).toContain("孙");
    expect(await 数("销管", [{ 字段: "姓名", 运算: "等于", 值: "外销" }], "同事"), "同事表按名字数范围外的").toBe(0);
  });
  it("系统管理员 / 条线总管理 / 只读管理员照旧全组织；数销售 5 个（只数在职，不含系统权限档干扰）", async () => {
    for (const 谁 of ["总管", "条线", "只读"] as const) {
      expect(await 数(谁, [角色条件("等于", "销售")]), `${谁} 数销售`).toBe(5);
      expect((await 名们(谁)).length, `${谁} 组织成员行数`).toBeGreaterThanOrEqual(14);
      expect(await 名们(谁, "同事"), `${谁} 同事表`).toContain("外销");
    }
  });
  it("兼角色按并集取宽：销售管理兼总管理（条线）/ 兼管理员 / 兼市场管理 不收窄", async () => {
    expect(await 数("兼条线", [角色条件("等于", "销售")]), "销售管理 + 条线总管理").toBe(5);
    expect(await 数("兼管理员", [角色条件("等于", "销售")]), "销售管理 + 管理员").toBe(5);
    await raw.entMember.update({ where: { userId: 人.销管 }, data: { bizRole: "sales_mgr,marketing_mgr" } }); 忘掉企业版范围();
    expect(await 数("销管", [角色条件("等于", "销售")]), "销售管理 + 市场管理").toBe(5);
    await raw.entMember.update({ where: { userId: 人.销管 }, data: { bizRole: "sales_mgr,sales" } }); 忘掉企业版范围();
    expect(await 数("销管", [角色条件("等于", "销售")]), "销售管理兼销售（销售不放宽）").toBe(5); // 4 个在职下属 + 自己
  });
  it("销售、市场、渠道运营现状不变：不收窄", async () => {
    for (const 谁 of ["外销", "市场", "渠道"] as const) expect(await 数(谁, [角色条件("等于", "销售")]), `${谁} 数销售`).toBe(5);
  });
  it("虚线下属的下属也算；换岗后（下实改挂别的上级）孙不再可见；另一位销售管理看不到本组的人", async () => {
    await raw.entMember.update({ where: { userId: 人.孙 }, data: { managerId: 人.下虚 } }); 忘掉企业版范围();
    expect(await 名们("销管"), "孙改挂虚线下属后仍在范围内").toContain("孙");
    expect(await 名们("销管"), "孙的下属小组跟着在范围内").toContain("小组");
    await raw.entMember.update({ where: { userId: 人.孙 }, data: { managerId: 人.外管 } }); 忘掉企业版范围();
    const 他 = await 名们("销管");
    expect(他, 他.join("、")).not.toContain("孙");
    expect(他, 他.join("、")).not.toContain("小组");
    expect(await 名们("外管"), "外管的下属").toContain("孙");
    expect(await 名们("外管")).not.toContain("下实");
  });
  it("停用的下属：停用前直属上级是销管，名册里只看（离职链），不丢；停用账号不进 list_users 默认名单", async () => {
    const 他 = await 名们("销管");
    expect(他, `默认只数在职，不带含停用不出现：${他.join("、")}`).not.toContain("停用");
    const 带 = (JSON.parse(await 跑("销管", "query_records", { 表: "组织成员", 条件: [], 取: 50, 含停用: true })).结果 as Record<string, unknown>[]).map((x) => String(x.成员));
    expect(带, `带 含停用 才出现（离职链只看）：${带.join("、")}`).toContain("停用");
    const 外带 = (JSON.parse(await 跑("外管", "query_records", { 表: "组织成员", 条件: [], 取: 50, 含停用: true })).结果 as Record<string, unknown>[]).map((x) => String(x.成员));
    expect(外带, "别的销售管理带 含停用 也看不到别人名下停用的人").not.toContain("停用");
    expect(await 跑("销管", "list_users", {})).not.toContain("停用");
  });
});

describe("T-0617 / T-0618 审修：只数在职 / 范围提示 / 范围外文案", () => {
  const 跑JSON = async (谁: 谁, name: string, args: Record<string, unknown>) => JSON.parse(await 跑(谁, name, args)) as Record<string, unknown>;
  it("组织成员表默认不数停用的人；带 含停用 才数（总管看全组织）", async () => {
    const 默认 = await 数("总管", []);
    const 带 = (await 跑JSON("总管", "query_records", { 表: "组织成员", 条件: [], 只计数: true, 含停用: true })).总数 as number;
    expect(带 - 默认, "停用 1 人").toBe(1);
    const 停用销售 = (await 跑JSON("总管", "query_records", { 表: "组织成员", 条件: [角色条件("等于", "销售")], 只计数: true, 含停用: true })).总数 as number;
    expect(停用销售).toBe(6);
  });
  it("范围提示：销管数销售结果带 范围 且含「下属」；总管不带", async () => {
    const 销管 = await 跑JSON("销管", "query_records", { 表: "组织成员", 条件: [角色条件("等于", "销售")], 只计数: true });
    expect(String(销管.范围), JSON.stringify(销管)).toContain("下属");
    const 取行 = await 跑JSON("销管", "query_records", { 表: "组织成员", 条件: [], 取: 5 });
    expect(String(取行.范围)).toContain("下属");
    const 分组 = await 跑JSON("销管", "query_records", { 表: "组织成员", 条件: [], 分组: "业务角色" });
    expect(String(分组.范围)).toContain("下属");
    const 总管 = await 跑JSON("总管", "query_records", { 表: "组织成员", 条件: [角色条件("等于", "销售")], 只计数: true });
    expect(总管).not.toHaveProperty("范围");
    const { TOOLS } = await import("@/lib/agent/tools");
    const { DEFAULT_BUSINESS } = await import("@/lib/business-config");
    const ctx = { userId: 人.销管, userName: "销管", b: DEFAULT_BUSINESS, recordOffset: 0, proposals: [] } as never;
    const 列 = await 以谁的身份(人.销管, () => TOOLS.find((x) => x.name === "list_users")!.run({}, ctx));
    expect(列.summary, 列.summary).toContain("下属");
  });
  it("范围外的上级显示「（不在你能看的范围）」，不是「—」", async () => {
    await raw.entMember.update({ where: { userId: 人.下实 }, data: { managerId: 人.外管 } }); // 下实的直属上级换成范围外的人
    await raw.entMember.update({ where: { userId: 人.销管 }, data: { dottedManagerId: 人.外管 } }); 忘掉企业版范围();
    const 行 = (await 跑JSON("销管", "query_records", { 表: "组织成员", 条件: [], 取: 50 })).结果 as Record<string, unknown>[];
    const 销管行 = 行.find((x) => x.成员 === "销管")!;
    expect(销管行.虚线上级, JSON.stringify(销管行)).toBe("（不在你能看的范围）");
  });
  it("收窄者按范围外人名换 id（同事表）：说「你能看的同事里没有叫 X 的」；总管仍是「没有叫 X 的同事」", async () => {
    const r = await 跑("销管", "query_records", { 表: "同事", 条件: [{ 字段: "姓名", 运算: "等于", 值: "外销" }], 只计数: true });
    expect(r, r).toContain("0");
    const 组织 = await 跑("销管", "query_records", { 表: "组织成员", 条件: [{ 字段: "成员", 运算: "等于", 值: "外销" }], 只计数: true });
    expect(组织, 组织).toContain("你能看的同事里没有叫");
    const 总 = await 跑("总管", "query_records", { 表: "组织成员", 条件: [{ 字段: "成员", 运算: "等于", 值: "不存在的人" }], 只计数: true });
    expect(总, 总).toContain("没有叫");
    expect(总, 总).not.toContain("你能看的");
  });
  it("业务表人名换 id 不分范围：项目负责人 = 下实、创建人 = 外销，销管按「创建人 = 外销」数 = 1；查不到用原文案", async () => {
    const 客 = await raw.customer.create({ data: { name: "测试客户甲", phone: "13800000001", salesOwnerId: 人.下实 } as never });
    await raw.project.create({ data: { name: "项目甲", customerId: 客.id, ownerId: 人.下实, creatorId: 人.外销 } });
    忘掉企业版范围();
    expect(await 数("销管", [{ 字段: "创建人", 运算: "等于", 值: "外销" }], "项目")).toBe(1);
    expect(await 数("销管", [{ 字段: "负责人", 运算: "等于", 值: "下实" }], "项目")).toBe(1);
    const 无 = await 跑("销管", "query_records", { 表: "项目", 条件: [{ 字段: "负责人", 运算: "等于", 值: "查无此人" }], 只计数: true });
    expect(无, 无).toContain("没有叫");
    expect(无, 无).not.toContain("你能看的");
  });
  it("同事表默认只数在职：总管 14、带 含停用 15；带「在职」条件不再叠；销管默认看不到停用者、含停用才看到；外管含停用也看不到", async () => {
    const q = async (谁: 谁, 条件: unknown[], 含停用?: boolean) => (JSON.parse(await 跑(谁, "query_records", { 表: "同事", 条件, 只计数: true, ...(含停用 ? { 含停用: true } : {}) })).总数) as number;
    expect(await q("总管", [])).toBe(14);
    expect(await q("总管", [], true)).toBe(15);
    expect(await q("总管", [{ 字段: "在职", 运算: "等于", 值: false }]), "条件里写了在职就不叠 active").toBe(1);
    const 停 = [{ 字段: "姓名", 运算: "等于", 值: "停用" }];
    expect(await q("销管", 停)).toBe(0);
    expect(await q("销管", 停, true)).toBe(1);
    expect(await q("外管", 停, true)).toBe(0);
  });
  it("summary 用教练.范围的准确文案：销管含本人", async () => {
    const r = await 跑("销管", "query_records", { 表: "组织成员", 条件: [], 只计数: true });
    expect(r, r).toContain("你本人");
  });
  it("list_users 说明按企业版拼接：非企业版不带「企业版数…」", async () => {
    const { TOOLS } = await import("@/lib/agent/tools");
    const d = () => TOOLS.find((x) => x.name === "list_users")!.description;
    expect(d()).toContain("组织成员");
    delete process.env.CRM_ENTERPRISE;
    try { expect(d()).not.toContain("组织成员"); } finally { process.env.CRM_ENTERPRISE = "1"; }
  });
});
