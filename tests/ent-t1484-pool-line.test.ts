/**
 * T-1484：客户在别线公海、项目还在手：项目页不给画像，X³ 两个工具也不说「系统自动填了哪几项」；开关关着照旧说。
 * 真库（拷出来的一份），走真的组织架构范围，数据全是编的。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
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
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ log: [{ emit: "event", level: "query" }], datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 北京日期, 北京时刻 } from "./helpers/beijing-date";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";


const 老板 = "ai_boss";
const 登 = (id: string, role = "SALES") => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role }; };
const ctx = (id: string): ToolContext => ({ userId: id, userName: id, b: { customer: "客户", brief: "", statusLabels: {}, 术语: {}, projectMode: true } as never, recordOffset: 0, proposals: [] });
const 跑 = (id: string, 工具: string, args: Record<string, unknown>, role = "SALES") => { 登(id, role); return 以谁的身份(id, () => TOOL_MAP.get(工具)!.run(args, ctx(id))); };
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
  await raw.followUp.create({ data: { customerId: c.id, ownerId: 老板, type: "call", title: "跟进", content: `${名}跟进正文XYZ`, occurredAt: 北京时刻(北京日期(-9)) } });
  if (公海) await raw.customerPool.create({ data: { customerId: c.id } });
  return c.id;
};


const 销管 = "p_mgr", 外贸员 = "p_out", 教练 = "p_coach", 市场 = "p_mkt", 旁人 = "p_other";
let 别项 = "", 常项 = "";
const 留 = (pid: string, at: Date) => raw.auditLog.create({ data: { at, userId: 外贸员, userName: "x", action: "ai_apply", entity: "Ai", entityId: "project_profile", summary: "x", detail: JSON.stringify({ 画像: { 号: "x", 项目: pid, 写入: [{ 键: "budgetLevel", 旧: [], 新: ["预算充足"] }], 可撤: true }, 沟通: "f1" }) } });
beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const [id, role] of [[老板, "ADMIN"], [销管, "SALES"], [外贸员, "SALES"], [教练, "SALES"], [市场, "SALES"], [旁人, "SALES"]]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role } });
  await raw.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 销管, bizRole: "sales_mgr", line: "内贸" }, { userId: 外贸员, bizRole: "sales", line: "外贸", dottedManagerId: 销管 }, { userId: 教练, bizRole: "coach" }, { userId: 市场, bizRole: "marketing" }, { userId: 旁人, bizRole: "sales" }] });
  const 别客 = await 建("探-别线客户", "外贸", "021-67890123", true, null), 常客 = await 建("探-常客户", "外贸", "021-67890124", false, 外贸员);
  别项 = (await raw.project.create({ data: { name: "探项甲", customerId: 别客, ownerId: 外贸员, creatorId: 外贸员, budgetLevel: "预算充足" } })).id;
  常项 = (await raw.project.create({ data: { name: "探项乙", customerId: 常客, ownerId: 外贸员, creatorId: 外贸员, budgetLevel: "预算充足" } })).id;
  await 留(别项, 北京时刻(北京日期(-8))); await 留(常项, 北京时刻(北京日期(-8)));
  await 设开关(true); 忘掉企业版范围();
});
afterAll(async () => { await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });
const 问 = async (id: string, 工具: string, 名: string, role = "SALES") => {
  const r = await 跑(id, 工具, 工具 === "list_projects" ? { keyword: 名 } : { 表: "项目", 条件: [{ 字段: "名称", 运算: "包含", 值: 名 }] }, role);
  const d = r.data as { 系统自动填?: { "这句原样带上（并说是哪个项目）": string }[] };
  return { 有项目: JSON.stringify(r.data).includes(名), 全: JSON.stringify(r.data), 填: d.系统自动填 };
};
describe("T-1484 别线公海", () => {
  it.each(["list_projects", "query_records"])("客户在别线公海：不带自动填；本线的项目照带（%s）", async (t) => {
    const x = await 问(销管, t, "探项甲");
    expect(x.有项目).toBe(true); expect(x.填).toBeUndefined();
    expect((await 问(销管, t, "探项乙")).填?.[0]["这句原样带上（并说是哪个项目）"]).toContain("预算充足");
  });
  it("get_customer 同样：别线公海客户不带，本线带", async () => {
    const 看 = async (项: string) => (await 跑(销管, "get_customer", { id: (await raw.project.findUniqueOrThrow({ where: { id: 项 } })).customerId }, "SALES")).data as { 系统自动填?: unknown[] } | undefined;
    expect((await 看(别项))?.系统自动填).toBeUndefined();
    expect((await 看(常项))?.系统自动填).toHaveLength(1);
  });
  it("「公海按业务线」关着：照旧带", async () => {
    await 设开关(false); 忘掉企业版范围();
    expect((await 问(销管, "list_projects", "探项甲")).填?.[0]["这句原样带上（并说是哪个项目）"]).toContain("预算充足");
  });
});
