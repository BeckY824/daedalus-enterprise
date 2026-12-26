/**
 * T-1153 返修 2：「按名字找到没有」只按这次回答真正给得出的算——别线真有和真没有时，话、数、名字、工具摘要一个字不差
 * （按名字列出来的那个名字除外）。时钟固定注入，虚构数据。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1153r2-"));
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

const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[], answer: "", n: 0 }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    model.n += 1;
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: `c${model.n}`, function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (_m: unknown, _o: unknown, token: (t: string) => void) => { token(model.answer); return model.answer; },
}));

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { runAgent } from "@/lib/agent/run";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 全局搜索 } from "@/app/(app)/global-search";
// 固定句写字面值，不从实现里引：旧代码上跑得出真红
const 别线没找到句 = "你看得到的范围里没有；别的业务线公海里的不在内。";
const 老板 = "t1153r_boss", 内销 = "t1153r_in";
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const ctx = (id: string): ToolContext => ({ userId: id, userName: id, b, recordOffset: 0, proposals: [], 问题: "帮我看看" });
const 现在 = new Date("2000-05-20T04:00:00Z");
const 前 = (分: number) => new Date(现在.getTime() - 分 * 60_000);
const 设开关 = async (on: boolean | null) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
  else await setSetting("enterprise.pool_by_line.on", on);
  invalidateSettingsCache();
};
const 登 = () => { 登录.user = { ...登录.user, id: 内销, name: 内销, email: `${内销}@x.com` }; };
const 跑 = (工具: string, args: Record<string, unknown>) => { 登(); return 以谁的身份(内销, () => TOOL_MAP.get(工具)!.run(args, ctx(内销))); };
const 搜 = (q: string) => { 登(); return 以谁的身份(内销, () => 全局搜索(q)); };
/** 出卡类工具：返回值 + 摆出来的卡 */
const 出卡跑 = async (工具: string, args: Record<string, unknown>) => { 登(); const c = ctx(内销); const r = await 以谁的身份(内销, () => TOOL_MAP.get(工具)!.run(args, c)); return { summary: r.summary, 全: JSON.stringify([r, c.proposals]) }; };
async function 问(调: { name: string; args: unknown }[], answer = "符合的有 0 个。") {
  model.calls = [...调]; model.answer = answer; 登();
  return (await 以谁的身份(内销, () => runAgent({ question: "帮我看看", 原话: "帮我看看", user: { id: 内销, name: 内销 }, b }))).text;
}

async function 客(name: string, bizLine: string, owner: string, 更: { pool?: boolean; lastFollowAt?: Date } = {}) {
  const c = await raw.customer.create({ data: { name, phone: "", bizLine, salesOwnerId: owner, lastFollowAt: 更.lastFollowAt ?? 前(60) } });
  if (更.pool !== false) await raw.customerPool.create({ data: { customerId: c.id } });
  return c.id;
}
const 清 = async () => {
  for (const t of ["ProjectNodeLog", "ProjectMember", "Project", "Contact", "FollowUp", "Contract", "CustomerPool", "AuditLog"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
};
/** 别线公海客户「测甲别线」和它名下一个项目；本线公海客户「测乙本线」垫底 */
async function 造别线(项目名 = "测甲别线项目", 项目在公海 = true) {
  const id = await 客("测甲别线", "外贸", 老板);
  await raw.project.create({ data: { name: 项目名, customerId: id, ownerId: 老板, creatorId: 老板, phase: "线索", node: "潜客培育", pooledAt: 项目在公海 ? 前(30) : null } });
  return id;
}
const 删别线 = async () => {
  await raw.project.deleteMany({ where: { customer: { name: "测甲别线" } } });
  await raw.customerPool.deleteMany({ where: { customer: { name: "测甲别线" } } });
  await raw.customer.deleteMany({ where: { name: "测甲别线" } });
  忘掉企业版范围();
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(现在);
  process.env.CRM_ENTERPRISE = "1"; process.env.AGENT_INTENTS = "0";
  delete process.env.DESKTOP_LOCAL;
  // 库是抄公用测试库来的：同片前一份留下的企业设置（字段权限开着 → 电话藏）会带红按号码找人那条
  await raw.setting.deleteMany({ where: { key: { startsWith: "enterprise." } } });
  for (const t of ["ProjectNodeLog", "ProjectMember", "Project", "Contact", "FollowUp", "Contract", "CustomerPool", "AuditLog", "EntMember"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.user.create({ data: { id: 内销, email: `${内销}@x.com`, name: 内销, password: "x", role: "SALES" } });
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: 老板, password: "x", role: "ADMIN" } });
  await raw.entMember.createMany({ data: [{ userId: 内销, line: "内贸" }, { userId: 老板, bizRole: "director" }] });
});
beforeEach(async () => { process.env.CRM_ENTERPRISE = "1"; await 设开关(true); await 清(); await 客("测乙本线", "内贸", 老板); 忘掉企业版范围(); });
afterAll(async () => { vi.useRealTimers(); await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

const 名 = { 字段: "项目名", 运算: "包含", 值: "测甲" };
const 排序 = { 字段: "更新时间", 降序: true };
const 成对 = async (调: { name: string; args: Record<string, unknown> }) => {
  const 取 = async () => { 忘掉企业版范围(); const r = await 跑(调.name, 调.args); return { 摘: r.summary, 数: JSON.stringify(r.data), 答: await 问([调]) }; };
  const 有 = await 取(); await 删别线(); const 无 = await 取();
  expect(有).toEqual(无);
  expect(无.答).toContain(别线没找到句);
};

describe("别线真有 / 真没有：整段回答一字不差", () => {
  it.each([
    ["计数", { 只计数: true }],
    ["分组", { 分组: "项目名" }],
    ["排序", { 排序 }],
    ["排序加只计数", { 排序, 只计数: true }],
  ])("项目表按名字 %s：项目在别线公海（计数、分组）", async (_n, 多) => {
    await 造别线();
    await 成对({ name: "query_records", args: { 表: "项目", 条件: [名], ...多 } });
  });
  it.each([
    ["计数", { 只计数: true }],
    ["分组", { 分组: "项目名" }],
    ["排序", { 排序 }],
  ])("客户在别线公海、项目没进公海：项目表按名字 %s", async (_n, 多) => {
    await 造别线("测甲别线项目", false);
    await 成对({ name: "query_records", args: { 表: "项目", 条件: [名], ...多 } });
  });
  it("list_projects 按客户名只看公海：别线客户名下没进公海的项目不算找到", async () => {
    await 造别线("独立名ZK单", false);
    await 成对({ name: "list_projects", args: { keyword: "测甲", pooled: true } });
  });
  it("按名字列出来：只多那个名字，总数照旧是 0", async () => {
    await 造别线();
    const 调 = { name: "query_records", args: { 表: "项目", 条件: [名] } };
    const 有 = await 跑(调.name, 调.args);
    expect(JSON.stringify(有.data)).toContain("测甲别线项目");
    expect((有.data as { 总数: number }).总数).toBe(0);
    expect(await 问([调])).not.toContain(别线没找到句);
    await 删别线();
    expect(((await 跑(调.name, 调.args)).data as { 总数: number }).总数).toBe(0);
    expect(await 问([调])).toContain(别线没找到句);
  });
});

describe("删除卡", () => {
  it("删除卡：别线有完全同名、本线只有名字包含的，本线候选照出", async () => {
    await 客("同名铺", "外贸", 老板);
    await 客("同名铺二店", "内贸", 内销, { pool: false });
    const r = await 跑("propose_customer_delete", { customer: "同名铺", reason: "帮我看看" });
    expect(r.summary).not.toBe("别业务线公海客户只给名");
  });
});

describe("换个写法才算找到", () => {
  const 查 = (q: string) => ({ name: "search_customers", args: { scope: "pool", query: q } });
  it("两个名字一有一无、词互相包含：照样提醒", async () => {
    expect(await 问([查("测乙本线分公司"), 查("测乙本线")], "没有测乙本线分公司。")).toContain(别线没找到句);
  });
  it("后一次的词是前一次的一部分、结果里有名字包含前一次的词：算找到", async () => {
    await 客("测丙总汇", "内贸", 内销, { pool: false });
    expect(await 问([{ name: "search_customers", args: { query: "丙总汇查无" } }, 查("测乙本线")])).toContain(别线没找到句);
    const 记 = await import("@/lib/agent/pool-line-note");
    const x = 记.新别线记();
    记.记别线(x, "search_customers", { summary: "", data: {}, 按名: { 词: "测丙总", 找到: false } });
    记.记别线(x, "search_customers", { summary: "", data: { customers: [{ name: "测丙总汇" }] }, 按名: { 词: "测丙", 找到: true } });
    expect(记.别线句(x, false)).toBeNull();
  });
});

describe("别线同名多：本线的不被挤掉", () => {
  const 别线一群 = async (前缀: string) => { for (let i = 0; i < 8; i++) await 客(`${前缀}${i}`, "外贸", 老板, { lastFollowAt: 前(i) }); };
  it("get_customer 按名字", async () => {
    await 别线一群("群丙");
    await 客("群丙-本人", "内贸", 内销, { pool: false, lastFollowAt: 前(999) });
    const r = await 跑("get_customer", { name: "群丙" });
    expect(JSON.stringify(r.data)).toContain("群丙-本人");
    expect(JSON.stringify(r.data)).toContain("群丙0");
  });
  it("find_person 退一步按姓开头找", async () => {
    for (let i = 0; i < 24; i++) await 客(`郗别${i}`, "外贸", 老板, { lastFollowAt: 前(i) });
    await 客("郗本人", "内贸", 内销, { pool: false, lastFollowAt: 前(999) });
    const r = await 跑("find_person", { name: "郗总" });
    expect(JSON.stringify(r.data)).toContain("郗本人");
    expect(JSON.stringify(r.data)).toContain("郗别0");
  });
  const 联系人一群 = async () => {
    for (let i = 0; i < 24; i++) await raw.contact.create({ data: { name: "温同名", customerId: await 客(`别家${i}`, "外贸", 老板), isPrimary: true } });
    await raw.contact.create({ data: { name: "温同名", position: "本线职位", customerId: await 客("本家", "内贸", 内销, { pool: false }) } });
  };
  it("find_person 同名联系人", async () => {
    await 联系人一群();
    const s = JSON.stringify((await 跑("find_person", { name: "温同名" })).data);
    expect(s).toContain("本线职位");
    // T-1153 补口径第 2 条：按联系人姓名不带出别线客户
    expect(s).not.toContain("别家");
  });
  it("全局搜索联系人组", async () => {
    await 联系人一群();
    const r = await 搜("温同名");
    expect(r.联系人.map((x) => x.附注).join()).toContain("本家");
    expect(r.联系人).toHaveLength(1);
    expect(r.客户.some((x) => x.name.startsWith("别家"))).toBe(false); // T-1153 补口径第 2 条
  });
  it("find_person 按号码找：同一个整号别线多，本人的不被挤掉", async () => {
    for (let i = 0; i < 24; i++) await raw.contact.create({ data: { name: `号别${i}`, phone: "0007700999", customerId: await 客(`号别家${i}`, "外贸", 老板, { lastFollowAt: 前(i) }), isPrimary: true } });
    await raw.contact.create({ data: { name: "号本人", phone: "0007700999", customerId: await 客("号本家", "内贸", 内销, { pool: false, lastFollowAt: 前(999) }), isPrimary: true } });
    const s = JSON.stringify((await 跑("find_person", { name: "0007700999" })).data);
    expect(s).toContain("号本家");
    expect(s).toContain("号本人");
    expect(s).toContain("号别家");
  });
  it("改联系人的建议卡：别线同名联系人多，照给本人的出卡", async () => {
    await 联系人一群();
    const r = await 出卡跑("propose_contact_update", { contact: "温同名", 改: [{ field: "position", value: "新职位" }], reason: "帮我看看" });
    expect(r.全).toContain("本家");
    expect(r.全).not.toContain("别家");
  });
  it("改联系人的建议卡：别线有完全同名、本线只有名字包含的，照给本线的出卡；本线没有才说是别线的", async () => {
    await raw.contact.create({ data: { name: "温同", customerId: await 客("别家独", "外贸", 老板), isPrimary: true } });
    const 卡 = () => 出卡跑("propose_contact_update", { contact: "温同", 改: [{ field: "position", value: "新职位" }], reason: "帮我看看" });
    expect((await 卡()).summary).toBe("没找到这位联系人");
    await raw.contact.create({ data: { name: "温同二", customerId: await 客("本家", "内贸", 内销, { pool: false }), isPrimary: true } });
    expect((await 卡()).全).toContain("本家");
  });
});
