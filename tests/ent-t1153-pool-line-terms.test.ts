/**
 * T-1153 补口径：别业务线公海客户，完整手机 / 微信 / 邮箱给客户名（不给别的），一截和联系人姓名当没搜到。时钟固定注入，虚构数据。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1153t-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => k === "home-paste-direct-write" }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: () => undefined }));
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
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { beijingDay } from "@/lib/business-clock";
import { 全局搜索 } from "@/app/(app)/global-search";
import { 搜客户 } from "@/app/(app)/customers/[id]/pick";
import { 按昵称定客户 } from "@/packs/feishu/lib/feishu-who";
import { 客户筛选条件 } from "@/app/(app)/customers/query";
import { 查号码 } from "@/app/(app)/customers/number-actions";
import { prisma } from "@/lib/prisma";
import { checkDuplicate } from "@/app/(app)/customers/actions";
import { 联系人号码先查, saveContact } from "@/app/(app)/customers/[id]/actions";
import { AI建档查重详 } from "@/lib/enterprise/ai-lead-dedupe";
import { 认客户 } from "@/lib/agent/direct-write";
import { 客户电话撞号 } from "@/lib/enterprise/customer-phone-db";

const 老板 = "t1153t_boss", 内销 = "t1153t_in", 总管 = "t1153t_mgr", 系管 = "t1153t_adm", 外销 = "t1153t_out", 市场 = "t1153t_mkt";
const 基 = Date.now();
const 现在 = new Date(基);
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const 设开关 = async (on: boolean | null) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
  else await setSetting("enterprise.pool_by_line.on", on);
  invalidateSettingsCache();
};
const 身 = <T,>(id: string, f: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role: id === 系管 ? "ADMIN" : "SALES" }; 忘掉企业版范围(); return 以谁的身份(id, f); };
const ctx = (id: string): ToolContext => ({ userId: id, userName: id, b, recordOffset: 0, proposals: [], 问题: "帮我看看" });
const 工具 = (id: string, 名: string, args: Record<string, unknown>) => 身(id, async () => JSON.stringify((await TOOL_MAP.get(名)!.run(args, ctx(id))).data));
const 入口: Record<string, (id: string, q: string) => Promise<string>> = {
  全局搜索: (id, q) => 身(id, async () => { const r = await 全局搜索(q); return JSON.stringify([r.客户, r.项目, r.联系人]); }),
  记沟通挑客户: (id, q) => 身(id, async () => JSON.stringify(await 搜客户(q))),
  search_customers: (id, q) => 工具(id, "search_customers", { query: q, scope: "pool" }),
  find_person: (id, q) => 工具(id, "find_person", { name: q }),
};
const 词: [string, string, boolean][] = [
  ["完整手机", "19900001111", true],
  ["一截手机", "9900001", false],
  ["完整微信（大小写、首尾空格）", "  WX_Fake_Alpha ", true],
  ["一截微信", "fake_alp", false],
  ["完整邮箱", "Alpha.Fake@Example.invalid", true],
  ["一截邮箱", "alpha.fake@exam", false],
  ["联系人姓名", "虚构联络甲", false],
];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(现在);
  process.env.CRM_ENTERPRISE = "1"; process.env.AGENT_INTENTS = "0";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ProjectNodeLog", "ProjectMember", "Project", "Contact", "FollowUp", "Contract", "CustomerPool", "AuditLog", "EntMember"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const [id, role] of [[老板, "ADMIN"], [内销, "SALES"], [总管, "SALES"], [系管, "ADMIN"], [外销, "SALES"], [市场, "SALES"]]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role } });
  await raw.entMember.createMany({ data: [{ userId: 内销, line: "内贸" }, { userId: 总管, line: "内贸", bizRole: "sales_mgr" }, { userId: 系管, bizRole: "admin" }, { userId: 外销, line: "外贸" }, { userId: 市场, line: "内贸", bizRole: "marketing_mgr" }] });
  const c = await raw.customer.create({ data: { name: "测甲别线", phone: "", school: "虚构别线学校", bizLine: "外贸", salesOwnerId: 老板 } });
  await raw.customerPool.create({ data: { customerId: c.id } });
  await raw.contact.create({ data: { customerId: c.id, name: "虚构联络甲", phone: "19900001111", wechat: "wx_fake_alpha", email: "alpha.fake@example.invalid" } });
  await 设开关(true);
});
afterAll(async () => { vi.useRealTimers(); await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe.each([["本线销售", 内销], ["本线销售管理", 总管]])("别线公海客户：%s", (_角, id) => {
  describe.each(Object.keys(入口))("%s", (口) => {
    it.each(词)("%s", async (_n, q, 给名) => {
      const 出 = await 入口[口](id, q);
      // 结果里可能带回用户自己打的词，只看客户名和名字以外的资料
      expect(出.includes("测甲别线")).toBe(给名);
      expect(出).not.toContain("虚构别线学校");
      if (q !== "虚构联络甲") expect(出).not.toContain("虚构联络甲");
    });
  });
});
describe("系统管理员不分线", () => {
  it.each(["19900001111", "虚构联络甲"])("全局搜索 %s 照给", async (q) => {
    expect(await 入口.全局搜索(系管, q)).toContain("测甲别线");
  });
});

describe("客户本线那一侧照给", () => {
  it.each(Object.keys(入口).flatMap((口) => ["19900001111", "虚构联络甲"].map((q) => [口, q])))("%s %s", async (口, q) => {
    // 记沟通挑客户本来就不按联系人姓名找，本线也一样（现状）
    const 给 = !(口 === "记沟通挑客户" && q === "虚构联络甲");
    expect((await 入口[口](外销, q)).includes("测甲别线")).toBe(给);
  });
});

describe("飞书按联系人名认客户", () => {
  const 认 = (id: string, 谁: string) => 身(id, async () => JSON.stringify(await 按昵称定客户({ 条: [{ 谁, 时间: "", 类: "文字", 文: "x" }, { 谁: id, 时间: "", 类: "文字", 文: "y" }], 我: { id, name: id }, 发送人号: "ou_t1153t" })));
  const 客id = async () => (await raw.customer.findFirstOrThrow({ where: { name: "测甲别线" } })).id;
  it.each([内销, 总管])("别线的人 %s：按联系人名当没找到，和没这个人一样", async (id) => {
    expect(await 认(id, "虚构联络甲")).toBe(await 认(id, "查无此人乙"));
    expect(await 认(id, "虚构联络")).not.toContain(await 客id());
  });
  it("客户名照认；本线的人、开关关着按联系人名照认", async () => {
    expect(await 认(内销, "测甲别线")).toContain(await 客id());
    expect(await 认(外销, "虚构联络甲")).toContain(await 客id());
    await 设开关(false);
    try { expect(await 认(内销, "虚构联络甲")).toContain(await 客id()); } finally { await 设开关(true); }
  });
});

describe("客户列表（别线销售）", () => {
  it("客户列表公海页签按完整手机不列出别线客户", async () => {
    const 行 = await 身(内销, async () => prisma.customer.findMany({ where: await 客户筛选条件({ keyword: "19900001111", pool: "1" }, 内销), select: { name: true } }));
    expect(行).toEqual([]);
  });
});

/** 查重撞号（11-09 X6 撞号必提示 ＋ E-881 别线只给客户名；总控 12-25 定）：别线公海客户只给客户名和在哪条线的公海 */
const 话 = "这个号码的客户「测甲别线」在外贸公海，本次录入已拦截";
const 不该给 = ["虚构别线学校", 老板, "虚构联络甲", beijingDay(现在)];
const 手机 = "19900001111";
const 联系人行 = [{ kind: "phone", value: 手机 }];
const 查重入口: Record<string, (id: string) => Promise<unknown>> = {
  查重框与向导: (id) => 身(id, () => 查号码("手机号", 手机)),
  "查重框（微信）": (id) => 身(id, () => 查号码("微信", "wx_fake_alpha")),
  "查重框（邮箱）": (id) => 身(id, () => 查号码("邮箱", "alpha.fake@example.invalid")),
  新建客户弹窗: (id) => 身(id, () => checkDuplicate(手机)),
  联系人失焦先查: (id) => 身(id, () => 联系人号码先查(联系人行)),
  改客户号码: (id) => 身(id, () => 客户电话撞号(prisma, undefined, { 值: 手机, 键: 手机 }, id, [id])),
  "X³与飞书AI建档": (id) => 身(id, () => AI建档查重详([{ 类型: "手机号", 值: 手机, 键: 手机 }], { id, name: id })),
};

describe.each([["别线销售", 内销], ["别线销售管理", 总管]])("查重撞别线公海客户：%s", (_角, id) => {
  it.each(Object.keys(查重入口))("%s 只给客户名和在公海", async (口) => {
    const 出 = JSON.stringify(await 查重入口[口](id));
    expect(出).toContain("测甲别线");
    expect(出).toContain("外贸");
    for (const x of 不该给) expect(出).not.toContain(x);
    expect(出).not.toMatch(/销售可领|公海去|可去公海领取/);
  });
  it("存联系人照旧拦下，只给客户名", async () => {
    const 自己的 = await raw.customer.create({ data: { name: `测乙自有-${id}`, phone: "", bizLine: "内贸", salesOwnerId: id } });
    const r = await 身(id, () => saveContact({ customerId: 自己的.id, name: "虚构新人", phone: 手机, isPrimary: false }));
    expect(r.ok).toBe(false);
    const 出 = JSON.stringify(r);
    expect(出).toContain("外贸公海的客户「测甲别线」");
    for (const x of 不该给) expect(出).not.toContain(x);
    await raw.customer.delete({ where: { id: 自己的.id } });
  });
});

it("别线公海那句话", async () => {
  expect(await 身(内销, () => 查号码("手机号", 手机))).toMatchObject({ 状态: "公海待捞", 提示: 话, 撞: { id: null, 别线公海: "外贸" } });
});

describe("查重撞公海客户：本线、市场、系统管理员、开关关着照旧给学校和原负责人", () => {
  it.each([["本线销售", 外销], ["市场管理", 市场], ["系统管理员", 系管]])("%s", async (_角, id) => {
    expect(await 查重入口.查重框与向导(id)).toMatchObject({ 状态: "公海待捞", 撞: { name: "测甲别线", school: "虚构别线学校", salesOwnerName: 老板 } });
  });
  it("开关关着的别线销售", async () => {
    await 设开关(false);
    try {
      expect(await 查重入口.查重框与向导(内销)).toMatchObject({ 撞: { school: "虚构别线学校", salesOwnerName: 老板 } });
      expect(JSON.stringify(await 查重入口.联系人失焦先查(内销))).toContain("虚构联络甲");
    } finally { await 设开关(true); }
  });
});

describe("AI 认客户（直写跟进）：别线公海客户的联系人姓名不当依据", () => {
  const 认 = async (id: string) => {
    const c = await raw.customer.findFirstOrThrow({ where: { name: "测甲别线" } });
    return 身(id, () => 认客户({ 原话: "刚和虚构联络甲通了电话", 卡们: [{ kind: "add_followup", id: "k1", customerId: c.id } as never], 我: id, 号: (p) => p, 入口: "首页AI框" }));
  };
  it("别线销售当没搜到", async () => { expect(await 认(内销)).toEqual({ 状态: "没认出", 原因: "原话里没依据" }); });
  it("本线销售照认", async () => { expect((await 认(外销)).状态).not.toBe("没认出"); });
});
