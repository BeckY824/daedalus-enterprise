/**
 * 待办（Task）只有本人能改 / 删 / 完成（12-07 收紧）：项目负责人 B 不是客户负责人，原来能动客户负责人 A 的待办，反过来 A 也能动 B 的。
 * 现在：不是本人的一律拒，系统管理员照旧放行。另锁：卡头 N 只数自己的；复盘页（board-todos-db）与计划页同一把可见条件。
 * 真库、真组织架构；时间 = Date.now() 基准 + 偏移，不写死日期。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-task-owner-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => { throw new Error("REDIRECT"); } }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 计入待办数的待办 } from "@/lib/enterprise/plan-owner-view";
import { 复盘待办of, 复盘待办计数 } from "@/lib/project/board-todos-db";
import { 同事待办挡, 别人待办话 } from "@/lib/enterprise/plan-project-guard";
import { saveTask, toggleTask, deleteTask } from "@/app/(app)/customers/[id]/actions";

const 销售A = "tow_a";
const 销售B = "tow_b";
const 销管 = "tow_mgr";
const 管理员 = "tow_admin";
const 总管 = "tow_boss";
const 角色: Record<string, string> = { [销售A]: "SALES", [销售B]: "SALES", [销管]: "SALES", [管理员]: "ADMIN", [总管]: "ADMIN" };
let 甲: string;
const 基准 = Date.now();

const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { id, name: id, email: `${id}@x.com`, role: 角色[id], title: "", avatar: null };
  忘掉企业版范围();
  return 以谁的身份(id, fn);
};
async function 建(title: string, ownerId: string) {
  return (await raw.task.create({ data: { customerId: 甲, ownerId, title, dueAt: new Date(基准 + 3 * 864e5) } })).id;
}
const 读 = (id: string) => raw.task.findUnique({ where: { id } });
const 改参 = (id: string, title: string) => ({ id, customerId: 甲, title, dueAt: new Date(基准 + 5 * 864e5).toISOString() });

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of Object.keys(角色)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: 角色[id] } });
  await raw.entMember.createMany({ data: [
    { userId: 销管, bizRole: "sales_mgr" },
    { userId: 销售A, bizRole: "sales", managerId: 销管 },
    { userId: 销售B, bizRole: "sales", managerId: 销管 },
    { userId: 管理员, bizRole: "admin" },
    { userId: 总管, bizRole: "director" },
  ] });
  甲 = (await raw.customer.create({ data: { name: "QA-待办本人客户甲", phone: "13800002703", salesOwnerId: 销售A } })).id;
  // B 是这位客户下项目的负责人（不是客户负责人）
  await raw.project.create({ data: { name: "QA-B的项目", customerId: 甲, ownerId: 销售B, creatorId: 销售B } });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});
beforeEach(() => {
  process.env.CRM_ENTERPRISE = "1";
  忘掉企业版范围();
});
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("待办只有本人能动", () => {
  it("项目负责人 B 动客户负责人 A 的待办：改 / 完成 / 删都被拒，待办不变", async () => {
    const id = await 建("A的待办-B来动", 销售A);
    expect((await 以(销售B, () => saveTask(改参(id, "被B改了")))).ok).toBe(false);
    expect((await 以(销售B, () => toggleTask(id, true))).ok).toBe(false);
    expect((await 以(销售B, () => deleteTask(id))).ok).toBe(false);
    const t = await 读(id);
    expect(t?.title).toBe("A的待办-B来动");
    expect(t?.done).toBe(false);
  });
  it("客户负责人 A 动项目负责人 B 的待办：改 / 完成 / 删都被拒", async () => {
    const id = await 建("B的待办-A来动", 销售B);
    expect((await 以(销售A, () => saveTask(改参(id, "被A改了")))).ok).toBe(false);
    expect((await 以(销售A, () => toggleTask(id, true))).ok).toBe(false);
    expect((await 以(销售A, () => deleteTask(id))).ok).toBe(false);
    const t = await 读(id);
    expect(t?.title).toBe("B的待办-A来动");
    expect(t?.done).toBe(false);
  });
  it("本人放行：A 动自己的、B 动自己的", async () => {
    const a = await 建("A自己的", 销售A);
    const b = await 建("B自己的", 销售B);
    expect((await 以(销售A, () => saveTask(改参(a, "A改自己")))).ok).toBe(true);
    expect((await 以(销售A, () => toggleTask(a, true))).ok).toBe(true);
    expect((await 以(销售B, () => toggleTask(b, true))).ok).toBe(true);
    expect((await 以(销售B, () => deleteTask(b))).ok).toBe(true);
    expect((await 以(销售A, () => deleteTask(a))).ok).toBe(true);
  });
  it("系统管理员（总管理）照旧放行：改 / 完成 / 删别人的待办；只读管理员（admin）动别人的仍被拒", async () => {
    const id = await 建("A的待办-总管理来动", 销售A);
    expect(await 以(总管, () => 同事待办挡({ id: 总管, role: 角色[总管] }, id))).toBeNull();
    expect((await 以(总管, () => saveTask(改参(id, "总管理改")))).ok).toBe(true);
    expect((await 以(总管, () => toggleTask(id, true))).ok).toBe(true);
    expect((await 以(管理员, () => deleteTask(id))).ok).toBe(false);
    expect((await 以(总管, () => deleteTask(id))).ok).toBe(true);
    expect(await 读(id)).toBeNull();
    // 同一条的同事 / 本人：同事被这一道拒，本人放行
    const 另 = await 建("A的待办-同事来动", 销售A);
    expect(await 以(销售B, () => 同事待办挡({ id: 销售B, role: 角色[销售B] }, 另))).toBe(别人待办话);
    expect(await 以(销售A, () => 同事待办挡({ id: 销售A, role: 角色[销售A] }, 另))).toBeNull();
  });
});

describe("卡头 N 只数自己的", () => {
  it("别人名下的待办（标 他人）不进数，没标的算本人", () => {
    expect(计入待办数的待办([{ id: "1" }, { id: "2", 他人: true }, { id: "3", 他人: false }]).map((x) => x.id)).toEqual(["1", "3"]);
  });
  it("RecordView 卡头 N 走这个函数、page 给别人的待办标 他人", () => {
    const dir = path.resolve(__dirname, "../src/app/(app)/customers/[id]");
    expect(fs.readFileSync(path.join(dir, "RecordView.tsx"), "utf8")).toContain("计入待办数的待办(openTasks)");
    expect(fs.readFileSync(path.join(dir, "page.tsx"), "utf8")).toMatch(/t\.ownerId !== me\.id \? \{ 他人: true, 可操作: 我是系统管理员 \}/);
  });
});

describe("复盘页同一把可见条件（E-925 / E-928）", () => {
  it("销售 A（客户负责人）看不到 B 在自己客户上的待办 / 不挂项目的计划，系统管理员全列；计数与列表一致", async () => {
    await raw.task.deleteMany({});
    await 建("A复盘-自己", 销售A);
    await 建("B复盘-同事", 销售B);
    await raw.followPlan.create({ data: { customerId: 甲, ownerId: 销售B, subject: "B复盘-同事计划", method: "PHONE", plannedAt: new Date(基准 + 2 * 864e5) } });
    const 内容 = (d: Awaited<ReturnType<typeof 复盘待办of>>) => d.行.map((x) => x.内容).sort();
    const A = await 以(销售A, () => 复盘待办of(undefined, { 我: { id: 销售A, role: 角色[销售A] } as never }));
    expect(内容(A)).toEqual(["A复盘-自己"]);
    const A数 = await 以(销售A, () => 复盘待办计数(undefined, undefined, { id: 销售A, role: 角色[销售A] }));
    expect(A数.all).toBe(A.总数);
    const 管 = await 以(总管, () => 复盘待办of(undefined, { 我: { id: 总管, role: 角色[总管] } as never }));
    expect(内容(管)).toEqual(["A复盘-自己", "B复盘-同事", "B复盘-同事计划"]);
    const 管数 = await 以(总管, () => 复盘待办计数(undefined, undefined, { id: 总管, role: 角色[总管] }));
    expect(管数.all).toBe(管.总数);
  });
});
