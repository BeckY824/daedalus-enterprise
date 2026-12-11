/**
 * find_person 开关「公海按业务线」开着时先按线滤再留 5 条（E-494 r10）：别线公海客户 / 联系人占满前几条也不挤掉本线的；
 * 别线只给名的最多 5 条；关着时取数与原来一样（前 5 条）。单独成文件：造的数据多，不动 ent-ai-pool-line 里按总数断言的用例。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-aislot-"));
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
const 造 = async (名: string, 线: string, 序: number) => {
  const c = await raw.customer.create({ data: { name: 名, phone: `1310000${String(++序号).padStart(4, "0")}`, bizLine: 线, salesOwnerId: 老板, lastFollowAt: new Date(2000000000000 - 序 * 1000) } });
  const 人 = await raw.contact.create({ data: { customerId: c.id, name: `${名}-人`, phone: `021-5550${String(序).padStart(4, "0")}`, isPrimary: true } });
  await raw.contactCustomer.create({ data: { contactId: 人.id, customerId: c.id } });
  await raw.customerPool.create({ data: { customerId: c.id } });
  return c.id;
};

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.user.create({ data: { id: 内销, email: `${内销}@x.com`, name: 内销, password: "x", role: "SALES" } });
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: 老板, password: "x", role: "ADMIN" } });
  await raw.entMember.createMany({ data: [{ userId: 内销, line: "内贸" }, { userId: 老板, bizRole: "director" }] });
  // 别线 8 位（最近跟进的排前，占满前 5 条）+ 本线 1 位（最旧，排最后）
  for (let i = 1; i <= 8; i++) await 造(`挤测-别线${i}`, "外贸", i);
  await 造("挤测-本线", "内贸", 20);
  忘掉企业版范围();
});
beforeEach(() => { process.env.CRM_ENTERPRISE = "1"; 忘掉企业版范围(); });
afterAll(async () => { await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

type 命中 = { 表: string; 条数: number; 记录: Record<string, unknown>[] };
const 表 = (r: { data: unknown }, 名: string) => ((r.data as { 结果?: 命中[] }).结果 ?? []).find((h) => h.表 === 名);

describe("find_person：先按线滤再留 5 条", () => {
  it("开：别线占满前 5 条时本线的客户、联系人仍在；别线只给名且最多 5 条、不露号码", async () => {
    await 设开关(true);
    const r = await 跑(内销, "find_person", { name: "挤测" });
    const 客户 = 表(r, "客户")!;
    const 名们 = 客户.记录.map((x) => String(x.姓名));
    expect(名们).toContain("挤测-本线");
    expect(名们.filter((n) => n.includes("别线")).length).toBeLessThanOrEqual(5);
    const 联系人 = 表(r, "联系人")!;
    expect(联系人.记录.map((x) => String(x.姓名))).toContain("挤测-本线-人");
    expect(联系人.记录.length).toBeLessThanOrEqual(5);
    expect(全文(r)).not.toMatch(/021-5550000[1-8]/);
  });
  it("关：取数与原来一样，只取前 5 条（本线排在后面时不在里面）", async () => {
    await 设开关(null);
    const r = await 跑(内销, "find_person", { name: "挤测" });
    const 客户 = 表(r, "客户")!;
    expect(客户.记录.length).toBe(5);
    expect(客户.记录.map((x) => String(x.姓名))).not.toContain("挤测-本线");
    expect(表(r, "联系人")!.记录.length).toBe(5);
  });
});
