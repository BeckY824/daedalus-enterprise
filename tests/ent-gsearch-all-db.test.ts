/**
 * T-0491 全局搜索「看全部」的「超上限」判定（真库）。原 ent-global-search 头注：企业版顶部全局搜索（U-项目-04）的角色范围，真库、走真的组织架构范围（visibility.ts + 加上限定），不 mock 范围：
 *   - 销售 A 只搜得到自己的客户、项目、联系人；销售 B 的一条都不出
 *   - A 的直属上级搜得到 A 的，搜不到 B 的
 *   - 总管理员全搜得到
 *   - 回收站里的不出；一个字不搜；不是企业版一律给空（桌面端 / 团队版 ⌘K 只跳页面）
 * 用拷出来的一份库、显式单连接，不碰共用的测试库（同 ent-contact-link-scope.test.ts）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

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
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能看项目, 能编辑项目, 能转让项目, 权限项目选, 带已加入 } from "@/lib/enterprise/permissions";
import { 全局搜索, 最近客户, type 全局搜索结果 } from "@/app/(app)/global-search";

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
/** 在公海的排在前面（时间设成更晚，默认序里先出）：公海的把第一页占满，非公海的在后面几批里，才测得出「只数非公海」 */
/** 固定的远期时刻（只用来排先后，不是日历日期任务） */
const 远期 = 4_102_444_800_000;
let 偏移 = 0;
async function 造(前缀: string, n: number, 人: string, 公海 = 0) {
  for (let i = 0; i < n + 公海; i++) {
    const 在池 = i >= n;
    const 晚 = 在池 ? new Date(远期 + ++偏移 * 1000) : undefined;
    const c = (await raw.customer.create({ data: { name: `${前缀}-${人}${i}公司`, phone: `139${String(++号).padStart(8, "0")}`, salesOwnerId: 人, ...(晚 ? { createdAt: 晚 } : {}) } })).id;
    // 客户放进公海（CustomerPool），名下项目跟着进项目公海（pooledAt），同「整个客户放进公海」
    if (在池) await raw.customerPool.create({ data: { customerId: c } });
    await raw.project.create({ data: { customerId: c, ownerId: 人, creatorId: 人, name: `${前缀}-${人}${i}项目`, phase: "商机", node: "明确需求", ...(晚 ? { pooledAt: 晚, updatedAt: 晚 } : {}) } });
    const p = (await raw.contact.create({ data: { customerId: c, name: `${前缀}-${人}${i}人` } })).id;
    await raw.contactCustomer.create({ data: { contactId: p, customerId: c } });
  }
}

/**
 * 只造项目（客户跟着建）：能看的 n 条（负责人 看的人），另造 藏 条别人负责 / 链外的，updatedAt 排在能看的前面（藏在前 = 把第一批占住）；
 * 夹在 夹位 之后指把藏的插在能看的第 夹位 条后面（updatedAt 落在能看的第 夹位 与第 夹位+1 之间）
 */
async function 造项目(前缀: string, n: number, 看的人: string, 建的人: string, 藏: number, 藏的负责人: string, 夹位 = 0, 藏的建的人 = 建的人, 藏的客户人 = 藏的负责人) {
  const 基 = 远期 + 1_000_000_000 + ++偏移 * 100_000;
  const 条 = async (名: string, 负责人: string, 时: Date, 建 = 建的人, 客户人 = 负责人) => {
    const c = (await raw.customer.create({ data: { name: `${名}公司`, phone: `139${String(++号).padStart(8, "0")}`, salesOwnerId: 客户人 } })).id;
    await raw.project.create({ data: { customerId: c, ownerId: 负责人, creatorId: 建, name: `${名}项目`, phase: "商机", node: "明确需求", updatedAt: 时 } });
  };
  for (let i = 0; i < n; i++) await 条(`${前缀}-看${i}`, 看的人, new Date(基 - i * 1000));
  for (let i = 0; i < 藏; i++) await 条(`${前缀}-藏${i}`, 藏的负责人, new Date(基 - (夹位 ? 夹位 * 1000 - 100 - i : -1000 - i)), 藏的建的人, 藏的客户人);
}

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [销售A, 销售B, 上级, 市管, 市员]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: 老板, password: "x", role: "ADMIN" } });
  await raw.user.create({ data: { id: 链外停用, email: `${链外停用}@x.com`, name: 链外停用, password: "x", role: "SALES", active: false } });
  await raw.entMember.createMany({ data: [{ userId: 销售A, managerId: 上级 }, { userId: 销售B }, { userId: 老板, bizRole: "director" }, { userId: 上级, bizRole: "sales_mgr" }, { userId: 市管, bizRole: "marketing_mgr" }, { userId: 链外停用, managerId: 销售B }, { userId: 市员, managerId: 市管 }] });
  await 造("QB超限", 2, 销售A);
  await 造("QB超限", 5, 销售B);
  await 造("QB六条", 6, 销售B);
  await 造("QB七条", 7, 销售B);
  // T-0491 看全部：组里含公海命中，落地列表（客户页默认不含公海客户、项目页不含公海项目）条数少于组里数的那几种
  await 造("QC池混", 4, 销售B, 3); // 7 条命中，4 条非公海：原问法「组内满 6 条、其中含公海，点看全部落地 0–4 条」
  await 造("QC六加池", 6, 销售B, 2); // 非公海刚好 6 + 公海 2
  await 造("QC七加池", 7, 销售B, 1); // 非公海 7 + 公海 1
  await 造("QC全池", 0, 销售B, 8); // 全是公海
  await 造("QC零加池", 0, 销售B, 2); // 非公海 0
  await 造("QC池占前页", 7, 销售B, 30); // 公海 30 条排在前（超过项目一批 24 条），非公海 7 条在后面几批
  // T-0671 项目组「能看项目」过滤、市场只看进度：命中多、可见少，「看全部」按可见数判
  await 造项目("QD链外六", 6, 销售A, 销售A, 8, 链外停用, 0, 链外停用, 销售A); // 销售管理：链外停用的 8 条排在前，能看的 6 条
  await 造项目("QD链外七", 7, 销售A, 销售A, 8, 链外停用, 0, 链外停用, 销售A);
  await 造项目("QE市场六", 6, 市管, 市管, 2, 销售B, 3, 市员); // 市管：自己负责的 6 条，别人负责的（只看进度）2 条夹在第 3、4 条中间
  await 造项目("QE市场七", 7, 市管, 市管, 2, 销售B, 3, 市员);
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

describe("全局搜索「超上限」：超过每组展示上限才标，展示仍只给上限条", () => {
  it("总管理员：7 条超限（超 = 客户 / 项目 / 联系人三组都真），展示 6 条", async () => {
    const r = await 搜(老板, "QB超限", "ADMIN");
    expect(r.客户).toHaveLength(6);
    expect(r.项目).toHaveLength(6);
    expect(r.联系人).toHaveLength(6);
    expect(r.超).toEqual({ 客户: true, 项目: true, 联系人: true });
  });
  it("刚好 6 条不标，7 条才标（边界）", async () => {
    expect((await 搜(老板, "QB六条", "ADMIN")).超).toEqual({ 客户: false, 项目: false, 联系人: false });
    expect((await 搜(老板, "QB七条", "ADMIN")).超).toEqual({ 客户: true, 项目: true, 联系人: true });
  });
  it("权限不放宽：销售 A 同一个词只看到自己的 2 条，不标超限（总管理员那 7 条的事他不知道）", async () => {
    const r = await 搜(销售A, "QB超限");
    expect(r.客户.map((x) => x.name).sort()).toEqual(["QB超限-ga_a0公司", "QB超限-ga_a1公司"]);
    expect(r.超).toEqual({ 客户: false, 项目: false, 联系人: false });
  });
  it("没搜到、词太短、没开企业版：都不标", async () => {
    expect((await 搜(老板, "QB没有这个词", "ADMIN")).超?.客户 ?? false).toBe(false);
    expect((await 搜(老板, "Q", "ADMIN")).超?.客户 ?? false).toBe(false);
  });
  // 「看全部」落地的列表不含公海客户 / 公海项目（客户页 pool:{is:null}、项目页 pooledAt:null），联系人页含公海客户名下的联系人（号码照打码），
  // 所以：客户、项目两组按非公海条数判超，联系人组仍按全部命中判
  it("原问法：组内满 6 条、其中含公海（7 条命中、非公海 4 条）：客户、项目不标超，不给一个落地列表只有 4 条的「看全部」", async () => {
    const r = await 搜(老板, "QC池混", "ADMIN");
    expect(r.客户).toHaveLength(6); // 组内照旧给满 6 条（含公海的，名字照旧打码规则）
    expect(r.项目).toHaveLength(6);
    expect(r.超, `期望 客户 false、项目 false、联系人 true，实际 ${JSON.stringify(r.超)}`).toEqual({ 客户: false, 项目: false, 联系人: true });
  });
  it("边界：非公海刚好 6 条（+公海 2）不标；非公海 7 条（+公海 1）才标", async () => {
    const 六 = await 搜(老板, "QC六加池", "ADMIN");
    expect(六.超, `非公海 6：期望 客户 false、项目 false，实际 ${JSON.stringify(六.超)}`).toMatchObject({ 客户: false, 项目: false });
    const 七 = await 搜(老板, "QC七加池", "ADMIN");
    expect(七.超, `非公海 7：期望 客户 true、项目 true，实际 ${JSON.stringify(七.超)}`).toMatchObject({ 客户: true, 项目: true });
  });
  it("边界：全公海 8 条、非公海 0 条：不标；展示仍给满 6 条", async () => {
    const r = await 搜(老板, "QC全池", "ADMIN");
    expect(r.客户).toHaveLength(6);
    expect(r.超, `全公海：期望 客户 false、项目 false，实际 ${JSON.stringify(r.超)}`).toMatchObject({ 客户: false, 项目: false });
    expect((await 搜(老板, "QC零加池", "ADMIN")).超).toMatchObject({ 客户: false, 项目: false });
  });
  it("公海 30 条排在前面占满第一批，后面还有 7 条非公海：照样标超（项目按批往后取）", async () => {
    const r = await 搜(老板, "QC池占前页", "ADMIN");
    expect(r.超, `期望 客户 true、项目 true，实际 ${JSON.stringify(r.超)}`).toMatchObject({ 客户: true, 项目: true });
    expect(r.客户).toHaveLength(6);
    expect(r.项目).toHaveLength(6);
  });
  // T-0671：项目组「能看项目」过滤（global-search.ts 取能开项目）：命中多、可见少，不能把读得到却进不去的算进「超」
  it("销售管理：命中 14 条（链外停用 8 条排前）、能看 6 条 → 不超；能看 7 条 → 超", async () => {
    const 六 = await 搜(上级, "QD链外六");
    expect(六.项目.map((x) => x.name).sort(), "能看 6 条：展示只含能看的").toEqual([0, 1, 2, 3, 4, 5].map((i) => `QD链外六-看${i}项目`));
    expect(六.超?.项目, `能看 6：期望 false，实际 ${JSON.stringify(六.超)}`).toBe(false);
    const 七 = await 搜(上级, "QD链外七");
    expect(七.项目.every((x) => x.name.includes("-看")), "能看 7 条：展示里没有链外的").toBe(true);
    expect(七.超?.项目, `能看 7：期望 true，实际 ${JSON.stringify(七.超)}`).toBe(true);
  });
  it("市场管理：别人负责的（只看进度）夹在中间，不出现在项目组，也不占「超」的数", async () => {
    const 六 = await 搜(市管, "QE市场六");
    expect(六.项目.map((x) => x.name).sort(), "6 条能进的 + 2 条只看进度夹中间：展示只有 6 条能进的").toEqual([0, 1, 2, 3, 4, 5].map((i) => `QE市场六-看${i}项目`));
    expect(六.超?.项目, `能进 6：期望 false，实际 ${JSON.stringify(六.超)}`).toBe(false);
    const 七 = await 搜(市管, "QE市场七");
    expect(七.项目.every((x) => x.name.includes("-看")), "能进 7 条：展示里没有只看进度的").toBe(true);
    expect(七.超?.项目, `能进 7：期望 true，实际 ${JSON.stringify(七.超)}`).toBe(true);
  });
  it("「按组织看客户」关着（数据层不限定）：销售管理搜项目，链外停用的靠「能看项目」过滤，命中 14 条、能看 6 条 → 不超；7 条 → 超", async () => {
    const 设 = async (v: "true" | "false") => { await raw.setting.update({ where: { key: 规则.按组织看客户.key }, data: { value: v } }); 忘掉企业版范围(); };
    await 设("false");
    try {
      const 六 = await 搜(上级, "QD链外六");
      expect(六.项目.map((x) => x.name).sort(), "能看 6 条：展示只含能看的（链外停用的 8 条被「能看项目」滤掉）").toEqual([0, 1, 2, 3, 4, 5].map((i) => `QD链外六-看${i}项目`));
      expect(六.超?.项目, `能看 6：期望 false，实际 ${JSON.stringify(六.超)}`).toBe(false);
      const 七 = await 搜(上级, "QD链外七");
      expect(七.项目.every((x) => x.name.includes("-看")), "能看 7 条：展示里没有链外的").toBe(true);
      expect(七.超?.项目, `能看 7：期望 true，实际 ${JSON.stringify(七.超)}`).toBe(true);
    } finally {
      await 设("true");
    }
  });
});
