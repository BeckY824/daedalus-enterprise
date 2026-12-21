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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0733-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
const 计 = vi.hoisted(() => ({ 配额: 0, 模型: 0, 提示词: [] as string[] }));
vi.mock("@/lib/ai-quota", () => ({ consumeUserAiQuota: () => { 计.配额++; return null; } }));
vi.mock("@/lib/llm", async (原) => ({ ...(await 原<object>()), chatJSON: async (p: string) => { 计.模型++; 计.提示词.push(p); return { message: "好", contactId: null, summary: "x", content: "x", type: "call", title: "t" }; } }));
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
import { 搜客户, 取客户选项 } from "@/app/(app)/customers/[id]/pick";
import { parseFollowUpDraft } from "@/app/(app)/customers/[id]/ai";
import { draftInvite } from "@/app/(app)/channels/ai";

const 老板 = "p3_boss";
const 内销 = "p3_in";
const 外销 = "p3_out";
const 登 = (id: string, role = "SALES") => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role }; };
const 设开关 = async (on: boolean | null) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
  else await setSetting("enterprise.pool_by_line.on", on);
  invalidateSettingsCache();
};
let 序 = 0;
const 建 = async (名: string, 线: string | null, 公海: boolean, 负责人: string, 号 = `139000${String(++序).padStart(5, "0")}`) => {
  const c = await raw.customer.create({ data: { name: 名, phone: 号, bizLine: 线, school: "某某学校", salesOwnerId: 负责人 } });
  const 人 = await raw.contact.create({ data: { customerId: c.id, name: `${名}-人`, position: "采购总监", phone: 号, isPrimary: true } });
  await raw.contactCustomer.create({ data: { contactId: 人.id, customerId: c.id } });
  if (公海) await raw.customerPool.create({ data: { customerId: c.id } });
  return c.id;
};
let 别线: string, 本线: string, 自己的: string, 推荐人公海: string, 被推荐: string;

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [内销, 外销, 老板]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: id === 老板 ? "ADMIN" : "SALES" } });
  await raw.entMember.createMany({ data: [{ userId: 内销, line: "内贸" }, { userId: 外销, line: "外贸" }, { userId: 老板, bizRole: "director" }] });
  别线 = await 建("搜测-外贸公海", "外贸", true, 老板);
  本线 = await 建("搜测-内贸公海", "内贸", true, 老板);
  自己的 = await 建("搜测-自己的", "内贸", false, 内销);
  推荐人公海 = await 建("13812345678", "外贸", true, 老板, "13812345678");
  被推荐 = await 建("搜测-被推荐", "内贸", false, 内销);
  await raw.customer.update({ where: { id: 被推荐 }, data: { referrerCustomerId: 推荐人公海 } });
  忘掉企业版范围();
});
beforeEach(async () => { process.env.CRM_ENTERPRISE = "1"; 计.配额 = 0; 计.模型 = 0; 计.提示词 = []; 登(内销); await 设开关(true); 忘掉企业版范围(); });
afterAll(async () => { await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe("T-0733 搜客户 / 取客户选项", () => {
  it("开：内贸销售搜到外贸公海客户只有名无附注，本线公海与自己的客户照常", async () => {
    const r = await 以谁的身份(内销, () => 搜客户("搜测"));
    const 别 = r.find((x) => x.id === 别线)!;
    expect(别.name).toBe("搜测-外贸公海");
    expect(别.附注).toBeNull();
    expect(r.find((x) => x.id === 本线)!.附注).toMatch(/某某学校/);
    expect(r.find((x) => x.id === 自己的)!.附注).toMatch(/某某学校/);
  });
  it("开：取客户选项对别线公海同样只给名；自己的照常", async () => {
    expect((await 以谁的身份(内销, () => 取客户选项(别线)))!.附注).toBeNull();
    expect((await 以谁的身份(内销, () => 取客户选项(自己的)))!.附注).toMatch(/某某学校/);
  });
  it("关：别线公海附注照旧", async () => {
    await 设开关(false);
    const r = await 以谁的身份(内销, () => 搜客户("搜测-外贸"));
    expect(r.find((x) => x.id === 别线)!.附注).toMatch(/某某学校/);
  });
});

describe("T-0733 解析速记", () => {
  it("开：别线公海客户被拒，不调模型、不扣频率次数", async () => {
    const r = await 以谁的身份(内销, () => parseFollowUpDraft({ customerId: 别线, text: "今天电话聊了报价" }));
    expect(r.ok).toBe(false);
    expect(计.模型).toBe(0);
    expect(计.配额).toBe(0);
  });
  it("开：自己的客户照常进模型", async () => {
    await 以谁的身份(内销, () => parseFollowUpDraft({ customerId: 自己的, text: "今天电话聊了报价" }));
    expect(计.配额).toBe(1);
    expect(计.模型).toBe(1);
  });
});

describe("T-0733 起草邀请的推荐人名", () => {
  it("推荐人在公海且名字是号码：提示词不含完整号码", async () => {
    await 以谁的身份(内销, () => draftInvite({ customerId: 被推荐 }));
    expect(计.提示词.length).toBe(1);
    expect(计.提示词[0]).not.toContain("13812345678");
    expect(计.提示词[0]).toContain("介绍来的");
  });
});
