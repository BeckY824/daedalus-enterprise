/**
 * T-0491 审后修复 1：全局搜索「看全部」的「超」必须和落地列表实际条数 > 6 一致（真库，各角色对拍）。
 *   1 销售默认落「我负责的」：组员客户、创建人只读客户不算（不多标）
 *   2 项目组关键词比法同项目页：只有客户简称命中的不算
 *   3 计数另跑落地列表那一份分批循环：公海项目再多也不占批（数查询次数）
 * 用拷出来的一份库、显式单连接，不碰共用的测试库。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 查询 = vi.hoisted(() => ({ 记: [] as { q: string; p: string }[] }));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-gsearch-all-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1`, log: [{ emit: "event", level: "query" }] });
  (raw as unknown as { $on: (e: string, f: (x: { query: string; params: string }) => void) => void }).$on("query", (x) => { 查询.记.push({ q: x.query, p: x.params }); });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 有管理范围 } from "@/lib/biz-core/permissions";
import { 生效客户范围 } from "@/lib/enterprise/customer-scope";
import { 客户筛选条件 } from "@/lib/enterprise/customer-list-query";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { prisma } from "@/lib/prisma";
import { 全局搜索 } from "@/actions/global-search";

const 销售A = "ga_a";
const 销售B = "ga_b";
const 老板 = "ga_boss";
const 上级 = "ga_mgr"; // 销售管理，下属 = 销售 A
const 链外停用 = "ga_gone_far"; // 停用前的上级是销售 B（不在销售管理的链里）：数据层读得到他的项目，详情进不去
const 市管 = "ga_mk"; // 市场管理
const 市员 = "ga_mk_sub"; // 市管的直属下属：他建的、分给圈外的项目，市管读得到但只看进度、进不了详情（自己建的有创建人豁免，所以要下属建）

const 搜 = (id: string, q: string, role = "SALES") => {
  登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role };
  return 以谁的身份(id, () => 全局搜索(q));
};

let 号 = 0;
/** 固定的远期时刻（只用来排先后，不是日历日期任务） */
const 远期 = 4_102_444_800_000;
let 偏移 = 0;

async function 一条(名: string, 负责人: string, 建的人: string, 简称?: string, 池 = false) {
  const 晚 = 池 ? new Date(远期 + ++偏移 * 1000) : undefined;
  const c = (await raw.customer.create({ data: { name: `${名}公司`, ...(简称 ? { shortName: 简称 } : {}), phone: `139${String(++号).padStart(8, "0")}`, salesOwnerId: 负责人, ...(晚 ? { createdAt: 晚 } : {}) } })).id;
  if (池) await raw.customerPool.create({ data: { customerId: c } });
  const p = (await raw.project.create({ data: { customerId: c, ownerId: 负责人, creatorId: 建的人, name: `${名}项目`, phase: "商机", node: "明确需求", ...(晚 ? { pooledAt: 晚, updatedAt: 晚 } : {}) } })).id;
  return { 客户: c, 项目: p };
}

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [销售A, 销售B, 上级, 市管]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: 老板, password: "x", role: "ADMIN" } });
  await raw.user.create({ data: { id: 市员, email: `${市员}@x.com`, name: 市员, password: "x", role: "SALES" } });
  await raw.entMember.createMany({ data: [{ userId: 市员, managerId: 市管, bizRole: "channel_ops" }, { userId: 销售A, managerId: 上级 }, { userId: 销售B }, { userId: 老板, bizRole: "director" }, { userId: 上级, bizRole: "sales_mgr" }, { userId: 市管, bizRole: "marketing_mgr" }] });
  // 对拍造数（关键词 QG对拍）：A 自己负责 3；B 负责 4（其中 2 条 A 是项目组员、2 条 A 是创建人只读）；市管自己负责 7
  for (let i = 0; i < 3; i++) await 一条(`QG对拍-A${i}`, 销售A, 销售A);
  const 组员 = [await 一条("QG对拍-B0", 销售B, 销售B), await 一条("QG对拍-B1", 销售B, 销售B)];
  for (const pid of 组员) await raw.projectMember.create({ data: { projectId: pid.项目, userId: 销售A, inviteStatus: "JOINED" } });
  for (const n of ["QG对拍-B2", "QG对拍-B3"]) {
    const r = await 一条(n, 销售B, 销售A);
    await raw.customerCreator.create({ data: { customerId: r.客户, userId: 销售A } });
  }
  for (let i = 0; i < 7; i++) await 一条(`QG对拍-M${i}`, 市管, 市管);
  // 只有客户简称命中的 7 条（全称、项目名都不含关键词）
  for (let i = 0; i < 7; i++) await 一条(`无关全称${i}`, 销售B, 销售B, "QH简称词");
  // 市场成员命中的全是只看进度项目：市员建、分给销售 B（市管读得到但进不了详情）5 条（落地 < 7）
  for (let i = 0; i < 5; i++) await 一条(`QJ只看进度-${i}`, 销售B, 市员);
  // 公海 300 条在前（updatedAt 更晚），非公海 8 条在后
  for (let i = 0; i < 8; i++) await 一条(`QI池前-${i}`, 销售B, 销售B);
  for (let i = 0; i < 300; i++) await 一条(`QI池前-池${i}`, 销售B, 销售B, undefined, true);
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});

beforeEach(() => {
  process.env.CRM_ENTERPRISE = "1";
  忘掉企业版范围();
});

afterAll(async () => {
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

/** 「看全部」落地列表的真实条数：客户页（该身份默认范围）/ 项目页，走页面同一批函数 */
async function 落地(id: string, 词: string, role = "SALES") {
  登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role };
  return 以谁的身份(id, async () => {
    const org = await 权限组织();
    const 范围 = 生效客户范围(undefined, 有管理范围(登录.user as never, org));
    const 客户 = await prisma.customer.count({ where: await 客户筛选条件({ keyword: 词, scope: 范围 }) });
    const 项目 = (await 读项目列表(登录.user as never, { keyword: 词 }, 公海超时收回)).总数;
    return { 客户, 项目 };
  });
}

describe("看全部「超」与落地列表条数对拍（各角色）", () => {
  const 角色: [string, string, string][] = [["销售", 销售A, "SALES"], ["销售管理", 上级, "SALES"], ["市场管理", 市管, "SALES"], ["总管理", 老板, "ADMIN"]];
  for (const [名, id, role] of 角色) {
    it(`${名}：客户、项目两组的「超」= 落地列表条数 > 6`, async () => {
      const r = await 搜(id, "QG对拍", role);
      const 数 = await 落地(id, "QG对拍", role);
      expect(r.超?.客户, `${名} 客户：落地 ${数.客户} 条，超=${r.超?.客户}`).toBe(数.客户 > 6);
      expect(r.超?.项目, `${名} 项目：落地 ${数.项目} 条，超=${r.超?.项目}`).toBe(数.项目 > 6);
    });
  }
  it("销售自己负责 3 + 组员 / 创建人客户 4：落地「我负责的」3 条，不超（原来按限定层数 7 条多标）", async () => {
    const r = await 搜(销售A, "QG对拍");
    expect((await 落地(销售A, "QG对拍")).客户).toBe(3);
    expect(r.超?.客户).toBe(false);
  });
  it("总管理 / 市场管理有这些客户才超：造数里至少有一方真超、一方不超（对拍不是全 false）", async () => {
    expect((await 搜(老板, "QG对拍", "ADMIN")).超?.客户).toBe(true);
    expect((await 搜(市管, "QG对拍")).超?.客户).toBe(true);
    expect((await 搜(销售A, "QG对拍")).超?.客户).toBe(false);
  });
});

describe("项目组关键词同项目页", () => {
  it("只有客户简称命中 7 条：项目页不列（只比客户全称），不超", async () => {
    const r = await 搜(老板, "QH简称词", "ADMIN");
    expect((await 落地(老板, "QH简称词", "ADMIN")).项目).toBe(0);
    expect(r.超?.项目, `期望 false，实际 ${JSON.stringify(r.超)}`).toBe(false);
  });
});

describe("计数不被公海拖垮", () => {
  it("公海 300 条排在前：项目计数 + 展示共不超过 2 批（按 24 条一批取）", async () => {
    查询.记.length = 0;
    const r = await 搜(老板, "QI池前", "ADMIN");
    const 批数 = 查询.记.filter((x) => /FROM `main`\.`Project`/.test(x.q) && /LIMIT/.test(x.q) && /[[,]\s*24\s*[\],]/.test(x.p)).length;
    expect(r.超?.项目).toBe(true);
    expect(批数, `按 24 条一批的项目查询 ${批数} 次`).toBeLessThanOrEqual(2);
  });
});

describe("计数先数到 7 再分批（市场成员只看进度项目）", () => {
  it("落地条数 < 7：计数一路只 1 句 count，不再取一遍项目（24 条一批的项目查询只剩展示那 1 批）", async () => {
    const r = await 搜(市管, "QJ只看进度");
    查询.记.length = 0;
    const r2 = await 搜(市管, "QJ只看进度");
    const 批 = 查询.记.filter((x) => /FROM `main`\.`Project`/.test(x.q) && /LIMIT/.test(x.q) && /[[,]\s*24\s*[\],]/.test(x.p));
    expect(r.项目.length).toBe(0);
    expect(r2.超?.项目).toBe(false);
    expect(批.length, `24 条一批的项目查询 ${批.length} 次`).toBe(1);
  });
});
