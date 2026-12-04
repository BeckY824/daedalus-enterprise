/**
 * E-821 阶段 2（带库）：兼教练（教练 + 项目组员）——参与项目的客户号码可见、非参与的打码；停用账号名下的客户并入读范围；
 * 复盘 / 数据页统计范围 = 全公司（和纯教练一样大，含停用账号）。用拷出来的一份库、显式单连接。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-e821-"));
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

import { prisma as db, defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 读组织 } from "@/lib/enterprise/org";
import { 号码脱敏器 } from "@/lib/enterprise/phone-mask";
import { 看板的人, 复盘负责人of } from "@/lib/project/board-member";
import { invalidateSettingsCache } from "@/lib/settings";

const 兼 = "e8_cp"; // coach + project_ops
const 纯 = "e8_c"; // coach
const 销 = "e8_s"; // sales
const 走 = "e8_off"; // sales，已停用，库里没有离职上级链
const 作为 = <T,>(id: string, f: () => Promise<T>) => 以谁的身份(id, f);
const 存设置 = async (key: string, v: unknown) => {
  await raw.setting.upsert({ where: { key }, update: { value: JSON.stringify(v) }, create: { key, value: JSON.stringify(v) } });
  invalidateSettingsCache();
  忘掉企业版范围();
};
let 序 = 0;
const 号 = () => `137${String(++序).padStart(8, "0")}`;
const 参与号 = 号(), 别人号 = 号(), 停用号 = 号();
const 客户名 = async (id: string) => (await 作为(id, () => db.customer.findMany())).map((c) => c.name).filter((n) => n.startsWith("客-")).sort();

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntBlocker", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"');
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  for (const id of [兼, 纯, 销, 走]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES", active: id !== 走 } });
  await raw.entMember.createMany({ data: [{ userId: 兼, bizRole: "coach,project_ops" }, { userId: 纯, bizRole: "coach" }, { userId: 销, bizRole: "sales" }, { userId: 走, bizRole: "sales" }] });
  const 建 = async (name: string, phone: string, owner: string) => {
    const c = await raw.customer.create({ data: { name, phone, salesOwnerId: owner } });
    const p = await raw.project.create({ data: { name: `项-${name}`, customerId: c.id, ownerId: owner, creatorId: owner, phase: "商机", node: "明确需求" } });
    return { c, p };
  };
  const 参 = await 建("客-参与", 参与号, 销);
  await 建("客-别人", 别人号, 销);
  await 建("客-停用", 停用号, 走);
  await raw.projectMember.create({ data: { projectId: 参.p.id, userId: 兼, inviteStatus: "JOINED" } });
  await 存设置(规则.按组织看客户.key, true);
  await 存设置(规则.字段权限.key, false);
}, 60_000);

beforeEach(() => 忘掉企业版范围());
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("兼教练的电话：参与的客户全号、非参与的打码", () => {
  it("兼教练：参与项目的客户号可见；非参与、停用账号名下的号码打码；纯教练全打码；销售自己的客户不打码", async () => {
    const 兼脱 = await 号码脱敏器(兼);
    expect(兼脱(参与号)).toBe(参与号);
    expect(兼脱(别人号)).toContain("*");
    expect(兼脱(停用号)).toContain("*");
    const 纯脱 = await 号码脱敏器(纯);
    expect(纯脱(参与号)).toContain("*");
    expect((await 号码脱敏器(销))(别人号)).toBe(别人号);
  });
});

describe("兼教练读范围并入停用账号名下的客户", () => {
  it("兼教练看得到全部三位客户（含停用账号名下的）；纯教练同；销售只看自己名下", async () => {
    expect(await 客户名(兼)).toEqual(["客-停用", "客-别人", "客-参与"]);
    expect(await 客户名(纯)).toEqual(["客-停用", "客-别人", "客-参与"]);
    expect(await 客户名(销)).toEqual(["客-别人", "客-参与"]);
  });
});

describe("统计范围：兼教练和纯教练一样看全公司（含停用账号），写范围不变", () => {
  it("复盘负责人of：兼教练 = null（不限）", async () => {
    const org = await 读组织();
    expect(复盘负责人of(org, 纯)).toBeNull();
    expect(复盘负责人of(org, 兼)).toBeNull();
    expect(复盘负责人of(org, 销)).toEqual([销]);
  });
  it("看板的人：兼教练 谁 = 不限、全看；选项里不含停用账号", async () => {
    const 纯人 = await 看板的人({ id: 纯, role: "SALES" });
    const 兼人 = await 看板的人({ id: 兼, role: "SALES" });
    expect(兼人.谁).toBeUndefined();
    expect(兼人.全看).toBe(纯人.全看);
    expect(兼人.选项?.map((o) => o.value).sort()).toEqual(纯人.选项?.map((o) => o.value).sort());
  });
});
