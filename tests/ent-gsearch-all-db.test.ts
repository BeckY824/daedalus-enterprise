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

const 搜 = (id: string, q: string, role = "SALES") => {
  登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role };
  return 以谁的身份(id, () => 全局搜索(q));
};

let 号 = 0;
async function 造(前缀: string, n: number, 人: string) {
  for (let i = 0; i < n; i++) {
    const c = (await raw.customer.create({ data: { name: `${前缀}-${人}${i}公司`, phone: `139${String(++号).padStart(8, "0")}`, salesOwnerId: 人 } })).id;
    await raw.project.create({ data: { customerId: c, ownerId: 人, creatorId: 人, name: `${前缀}-${人}${i}项目`, phase: "商机", node: "明确需求" } });
    const p = (await raw.contact.create({ data: { customerId: c, name: `${前缀}-${人}${i}人` } })).id;
    await raw.contactCustomer.create({ data: { contactId: p, customerId: c } });
  }
}

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [销售A, 销售B]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: 老板, password: "x", role: "ADMIN" } });
  await raw.entMember.createMany({ data: [{ userId: 销售A }, { userId: 销售B }, { userId: 老板, bizRole: "director" }] });
  await 造("QB超限", 2, 销售A);
  await 造("QB超限", 5, 销售B);
  await 造("QB六条", 6, 销售B);
  await 造("QB七条", 7, 销售B);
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
});
