/**
 * 首页 AI 工具（find_person / search_customers / get_customer / query_records）：开关「公海按业务线」开着时，别线公海客户只回客户名（P-公海-21，E-881 一）；
 * 本线、判不出线、自己是项目组员的、系统管理员照旧；关着与开关出现前一致。真库（拷出来的一份），走真的组织架构范围。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-aipool-"));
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
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";


const 老板 = "ai_boss";
const 内销 = "ai_line_in";
const 登 = (id: string, role = "SALES") => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role }; };
const ctx = (id: string): ToolContext => ({ userId: id, userName: id, b: { customer: "客户", brief: "", statusLabels: {}, 术语: {}, projectMode: true } as never, recordOffset: 0, proposals: [] });
const 跑 = (id: string, 工具: string, args: Record<string, unknown>, role = "SALES") => { 登(id, role); return 以谁的身份(id, () => TOOL_MAP.get(工具)!.run(args, ctx(id))); };
const 全文 = (r: { summary: string; data: unknown }) => `${r.summary}\n${JSON.stringify(r.data)}`;
const 设开关 = async (on: boolean | null) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
  else await setSetting("enterprise.pool_by_line.on", on);
  invalidateSettingsCache();
};
let 序号 = 0;
const 建 = async (名: string, 线: string | null, 号: string, 公海: boolean, 负责人: string | null) => {
  const c = await raw.customer.create({ data: { name: 名, phone: `1300000${String(++序号).padStart(4, "0")}`, bizLine: 线, school: "某某学校", remark: "备注里的话", salesOwnerId: 负责人 ?? 老板 } });
  const 人 = await raw.contact.create({ data: { customerId: c.id, name: `${名}-人`, position: "采购总监", phone: 号, wechat: `wx_${号.slice(-4)}`, isPrimary: true } });
  await raw.contactCustomer.create({ data: { contactId: 人.id, customerId: c.id } });
  await raw.followUp.create({ data: { customerId: c.id, ownerId: 老板, type: "call", title: "跟进", content: `${名}跟进正文XYZ`, occurredAt: new Date() } });
  if (公海) await raw.customerPool.create({ data: { customerId: c.id } });
  return c.id;
};
let 别线: string, 别线组员: string;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.user.create({ data: { id: 内销, email: `${内销}@x.com`, name: 内销, password: "x", role: "SALES" } });
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: 老板, password: "x", role: "ADMIN" } });
  await raw.entMember.createMany({ data: [{ userId: 内销, line: "内贸" }, { userId: 老板, bizRole: "director" }] });
  别线 = await 建("线测-别线公海", "外贸", "021-67890123", true, null);
  await 建("线测-本线公海", "内贸", "021-67890124", true, null);
  await 建("线测-判不出线", null, "021-67890126", true, null);
  别线组员 = await 建("线测-别线组员", "外贸", "021-67890127", true, null);
  const 项目 = await raw.project.create({ data: { name: "线测-组员项目", customerId: 别线组员, ownerId: 老板, creatorId: 老板 } });
  await raw.projectMember.create({ data: { projectId: 项目.id, userId: 内销, inviteStatus: "JOINED" } });
  await raw.project.create({ data: { name: "线测-别线项目", customerId: 别线, ownerId: 老板, creatorId: 老板, remark: "项目备注YYY" } });
  忘掉企业版范围();
});
beforeEach(() => { process.env.CRM_ENTERPRISE = "1"; 忘掉企业版范围(); });
afterAll(async () => { await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

const 漏 = /采购总监|67890123|021-6789|wx_0123|某某学校|备注里的话|跟进正文XYZ|线测-别线公海-人/;

describe("首页 AI 工具：开关开时别线公海客户只回客户名", () => {
  it("开：find_person 按号码 / 按联系人名 —— 只给客户名和 id", async () => {
    await 设开关(true);
    for (const q of ["021-67890123", "67890123", "线测-别线公海-人"]) {
      const r = await 跑(内销, "find_person", { name: q });
      // 用户自己输入的号码 / 名字回显在 summary 与「按号码」里不算泄露，先去掉再查
      const 去回显 = 全文(r).split(q).join("").split("02167890123").join("");
      expect(去回显).not.toMatch(漏);
      // 公海里号码只认整号（片段不命中，原有口径），所以片段那一条只查不泄露
      // T-1153 补口径：整号给客户名（第 1 条）；联系人姓名当没搜到（第 2 条）
      if (q === "021-67890123") { expect(全文(r)).toContain("线测-别线公海"); expect(全文(r)).toContain(别线); }
      if (q === "线测-别线公海-人") expect(全文(r)).not.toContain(别线);
    }
  });
  it("开：find_person 按客户名 —— 学校、跟进状态等不回", async () => {
    await 设开关(true);
    const r = await 跑(内销, "find_person", { name: "线测-别线公海" });
    expect(全文(r)).not.toMatch(漏);
    expect(全文(r)).toContain("线测-别线公海");
  });
  it("开：search_customers scope=pool 别线行只有名字，本线行照旧", async () => {
    await 设开关(true);
    const r = await 跑(内销, "search_customers", { query: "线测-", scope: "pool" });
    const 行 = (r.data as { customers: Record<string, unknown>[] }).customers;
    const 别 = 行.find((x) => x.name === "线测-别线公海")!;
    expect(别).toBeTruthy();
    expect(JSON.stringify(别)).not.toMatch(漏);
    expect(行.find((x) => x.id === 别线组员)!.school).toBe("某某学校");
    expect(行.some((x) => x.name === "线测-本线公海")).toBe(true);
  });
  it("开：get_customer 别线公海只回名字；本线、判不出线、组员照旧", async () => {
    await 设开关(true);
    const r = await 跑(内销, "get_customer", { id: 别线 });
    expect(全文(r)).not.toMatch(漏);
    expect(全文(r)).toContain("线测-别线公海");
    for (const id of [别线组员]) expect(全文(await 跑(内销, "get_customer", { id }))).toContain("采购总监");
  });
  it("开：query_records 联系人 / 跟进 别线公海的行不回内容", async () => {
    await 设开关(true);
    const r = await 跑(内销, "query_records", { 表: "联系人", 条件: [{ 字段: "姓名", 运算: "包含", 值: "线测-别线公海" }] });
    expect(全文(r)).not.toMatch(漏);
  });
  it("开：系统管理员照旧", async () => {
    await 设开关(true);
    expect(全文(await 跑(老板, "get_customer", { id: 别线 }, "ADMIN"))).toContain("采购总监");
  });
  it.each([["没设", null], ["显式关", false]] as const)("关（%s）：别线公海 get_customer / find_person 与改前一致（出职位、号码按公海码）", async (_n, v) => {
    await 设开关(v);
    expect(全文(await 跑(内销, "get_customer", { id: 别线 }))).toMatch(/采购总监/);
    expect(全文(await 跑(内销, "find_person", { name: "线测-别线公海-人" }))).toMatch(/采购总监/);
  });
});

describe("审后修（四）：query_records 分组 / 计数 / 项目表、propose_contact_update、search_customers 计数", () => {
  const 组 = async (id: string, 参: Record<string, unknown>) => (await 跑(id, "query_records", 参)) as { summary: string; data: Record<string, unknown> & { 分组?: Record<string, unknown>[]; 总数: number } };
  it("开：联系人按姓名分组不出别线公海客户的人", async () => {
    await 设开关(true);
    const r = await 组(内销, { 表: "联系人", 分组: "姓名" });
    expect(全文(r)).not.toContain("线测-别线公海-人");
    expect(全文(r)).toContain("线测-本线公海-人");
    expect(全文(r)).toContain("线测-别线组员-人");
  });
  it("开：联系人按另一列分组、只计数的总数不含别线；另有不回的不带数字", async () => {
    await 设开关(true);
    const 分 = await 组(内销, { 表: "联系人", 分组: "与学员的关系" });
    expect(分.data.分组!.reduce((a, x) => a + (x["条数"] as number), 0)).toBe(3);
    const 数 = await 组(内销, { 表: "联系人", 只计数: true });
    expect(数.data.总数).toBe(3);
    const 行 = await 组(内销, { 表: "联系人" });
    expect(行.data.总数).toBe(3);
    expect(JSON.stringify(行.data.另有不回的 ?? "")).not.toMatch(/\d/);
    expect(全文(行)).not.toContain("线测-别线公海-人");
  });
  it("开：跟进记录按所属客户计数不含别线", async () => {
    await 设开关(true);
    const 数 = await 组(内销, { 表: "跟进记录", 只计数: true });
    expect(数.data.总数).toBe(3);
  });
  it("开：项目表别线公海客户名下的项目只留项目名和所属客户名", async () => {
    await 设开关(true);
    const r = await 组(内销, { 表: "项目" });
    const 行 = (r.data.结果 as Record<string, unknown>[]).find((x) => x["项目名称"] === "线测-别线项目" || x.name === "线测-别线项目");
    expect(行).toBeTruthy();
    expect(Object.keys(行!).sort().length).toBeLessThanOrEqual(3);
    expect(JSON.stringify(行)).not.toContain("项目备注YYY");
  });
  it("开：propose_contact_update 别线公海客户的联系人不出卡", async () => {
    await 设开关(true);
    const ctx2 = ctx(内销);
    const r = await 以谁的身份(内销, () => TOOL_MAP.get("propose_contact_update")!.run({ contact: "线测-别线公海-人", 改: [{ field: "position", value: "总监" }], reason: "测" }, ctx2));
    expect(r.summary).toBe("没找到这位联系人"); // 和真没有这位时同一句（T-1153）
    expect(ctx2.proposals.length).toBe(0);
  });
  it("开：search_customers 计数、公海数不含别线，行里别线仍只给名", async () => {
    await 设开关(true);
    const r = await 跑(内销, "search_customers", { query: "线测-", scope: "pool" });
    const d = r.data as { total: number; 分组: Record<string, number> };
    expect(d.total).toBe(3);
    expect(Object.values(d.分组).reduce((a, b) => a + b, 0)).toBe(3);
  });
  it.each([["没设", null], ["显式关", false]] as const)("关（%s）：同场景与改前一致（含别线的人、总数 4、计数 4、出卡）", async (_n, v) => {
    await 设开关(v);
    expect(全文(await 组(内销, { 表: "联系人", 分组: "姓名" }))).toContain("线测-别线公海-人");
    expect((await 组(内销, { 表: "联系人", 只计数: true })).data.总数).toBe(4);
    expect((await 组(内销, { 表: "跟进记录", 只计数: true })).data.总数).toBe(4);
    expect(全文(await 组(内销, { 表: "联系人" }))).not.toContain("另有不回的");
    const r = await 跑(内销, "search_customers", { query: "线测-", scope: "pool" });
    expect((r.data as { total: number }).total).toBe(4);
    const ctx2 = ctx(内销);
    await 以谁的身份(内销, () => TOOL_MAP.get("propose_contact_update")!.run({ contact: "线测-别线公海-人", 改: [{ field: "position", value: "总监" }], reason: "测" }, ctx2));
    expect(ctx2.proposals.length).toBe(1);
  });
});

describe("审后修（五）：公海表 / 客户表带公海页签 / 项目表 / 线索表 计数分组不含别线；search_customers 摘要", () => {
  type 结 = { summary: string; data: Record<string, unknown> & { 分组?: Record<string, unknown>[]; 总数: number; 结果?: Record<string, unknown>[] } };
  const 查 = async (id: string, 参: Record<string, unknown>, 页面筛选?: Record<string, unknown>, 只用项目 = true) => {
    登(id);
    const c = ctx(id);
    // 线索表只在不是「只用项目」的企业版里查得到（项目模式下线索是项目的阶段）
    const 上下文 = { ...c, b: { ...c.b, projectMode: 只用项目 }, ...(页面筛选 ? { 页面筛选 } : {}) } as ToolContext;
    return (await 以谁的身份(id, () => TOOL_MAP.get("query_records")!.run(参, 上下文))) as 结;
  };
  const 条数和 = (r: 结) => r.data.分组!.reduce((a, x) => a + (x["条数"] as number), 0);
  let 别线线索: string;
  beforeAll(async () => {
    const l = await raw.lead.create({ data: { name: "线测-线索甲", contact: "线索联系人ZZZ", phone: "13500009999", ownerId: 内销, status: "已转化", customerId: 别线 } as never });
    别线线索 = l.id;
    await raw.lead.create({ data: { name: "线测-线索乙", contact: "没转的", phone: "13500008888", ownerId: 内销 } as never });
  });
  it("开：公海表按进公海原因分组 / 按退回人分组 / 只计数，都不含别线公海客户", async () => {
    await 设开关(true);
    expect(条数和(await 查(内销, { 表: "公海", 分组: "原因" }))).toBe(3);
    expect(条数和(await 查(内销, { 表: "公海", 分组: "退回人" }))).toBe(3);
    const 数 = await 查(内销, { 表: "公海", 只计数: true });
    expect(数.data.总数).toBe(3);
    expect(全文(数)).toContain("另有不回的");
  });
  it("开：公海表取行不出别线公海客户", async () => {
    await 设开关(true);
    const r = await 查(内销, { 表: "公海" });
    expect(r.data.总数).toBe(3);
    expect(r.data.结果!.some((x) => JSON.stringify(x).includes(别线))).toBe(false);
  });
  it("开：客户表带公海页签筛选，计数 / 分组 / 取行都不含别线（1212A-64b 起页签里别线整行不出，AI 同一份条件）", async () => {
    await 设开关(true);
    const 筛 = { pool: "1" };
    expect((await 查(内销, { 表: "客户", 只计数: true }, 筛)).data.总数).toBe(3);
    expect(条数和(await 查(内销, { 表: "客户", 分组: "跟进状态" }, 筛))).toBe(3);
    const 行 = await 查(内销, { 表: "客户" }, 筛);
    expect(行.data.总数).toBe(3);
    expect(行.data.结果!).toHaveLength(3);
    expect(行.data.结果!.some((x) => JSON.stringify(x).includes(别线) || JSON.stringify(x).includes("线测-别线公海"))).toBe(false);
  });
  it("开：项目表总数 / 分组 / 合计不含别线公海客户名下的项目，取行仍给项目名", async () => {
    await 设开关(false);
    const 关数 = (await 查(内销, { 表: "项目", 只计数: true })).data.总数;
    await 设开关(true);
    expect((await 查(内销, { 表: "项目", 只计数: true })).data.总数).toBe(关数 - 1);
    expect(条数和(await 查(内销, { 表: "项目", 分组: "阶段" }))).toBe(关数 - 1);
    const 行 = await 查(内销, { 表: "项目" });
    expect(JSON.stringify(行.data.结果)).toContain("线测-别线项目");
  });
  it("开：线索表已转成别线公海客户的线索，行不回电话 / 联系人，计数不含；没转的照旧", async () => {
    await 设开关(true);
    const r = await 查(内销, { 表: "线索" }, undefined, false);
    expect(全文(r)).not.toMatch(/线索联系人ZZZ|13500009999|线测-线索甲/);
    expect(全文(r)).toContain("线测-线索乙");
    expect((await 查(内销, { 表: "线索", 只计数: true }, undefined, false)).data.总数).toBe(1);
  });
  it("开：list_leads 同样不回已转成别线公海客户的线索", async () => {
    await 设开关(true);
    expect(全文(await 跑(内销, "list_leads", {}))).not.toMatch(/线索联系人ZZZ|13500009999/);
  });
  it("开：find_person 按线索联系人名找，已转成别线公海客户的线索不回联系人和电话；没转的照旧", async () => {
    await 设开关(true);
    const r1 = await 跑(内销, "find_person", { name: "线索联系人ZZZ" });
    expect(全文(r1)).not.toMatch(/13500009999|线测-线索甲/); // 摘要会回显问的词，只比电话和线索名
    const r2 = await 跑(内销, "find_person", { name: "没转的" });
    expect(全文(r2)).toContain("没转的");
  });
  it.each([["没设", null], ["显式关", false]] as const)("关（%s）：find_person 按线索联系人名找照旧回联系人", async (_n, v) => {
    await 设开关(v);
    expect(全文(await 跑(内销, "find_person", { name: "线索联系人ZZZ" }))).toContain("线索联系人ZZZ");
  });
  it("开：search_customers 摘要人数用 total，别线只给名的补一句不带数字的说明", async () => {
    await 设开关(true);
    const r = await 跑(内销, "search_customers", { query: "线测-", scope: "pool" });
    expect(r.summary).toContain("3 位");
    expect(r.summary).not.toContain("4 位");
    expect(r.summary).toContain("别业务线公海客户只给名、没算进计数");
  });
  it("开：search_customers 只剩别线时说「可算进来的没有」", async () => {
    await 设开关(true);
    const r = await 跑(内销, "search_customers", { query: "别线公海", scope: "pool" });
    expect(r.summary).toContain("可算进来的没有");
    expect(r.summary).not.toMatch(/\d+ 位/);
  });
  it.each([["没设", null], ["显式关", false]] as const)("关（%s）：公海 4、客户表公海页签 4、线索 2、项目不扣，摘要无补句", async (_n, v) => {
    await 设开关(v);
    expect((await 查(内销, { 表: "公海", 只计数: true })).data.总数).toBe(4);
    expect((await 查(内销, { 表: "客户", 只计数: true }, { pool: "1" })).data.总数).toBe(4);
    expect((await 查(内销, { 表: "线索", 只计数: true }, undefined, false)).data.总数).toBe(2);
    expect(全文(await 查(内销, { 表: "线索" }, undefined, false))).toContain("线索联系人ZZZ");
    const 项目数 = (await 查(内销, { 表: "项目", 只计数: true })).data.总数;
    expect(项目数).toBeGreaterThanOrEqual(2);
    const r = await 跑(内销, "search_customers", { query: "线测-", scope: "pool" });
    expect(r.summary).toContain("4 位");
    expect(r.summary).not.toContain("没算进计数");
    expect(别线线索).toBeTruthy();
  });
});

