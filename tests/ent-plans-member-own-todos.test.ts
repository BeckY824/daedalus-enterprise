/**
 * E-1218（Even 12-11，P-看-08 / P-看-22）：项目组员（不是客户负责人、不是项目负责人）在「跟进计划」页只放自己名下的待办、计划，
 * 别人在这位客户上建的，他到客户页里只读看（客户页读不收窄）；客户负责人、项目负责人在计划页仍见该客户名下全部。
 * 「自己的」= ownerId 是我。真库、真组织架构。时间 = Date.now() 基准 + 偏移，不写死日期。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-e1218-"));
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

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 取计划页属性 } from "@/app/(app)/follow-ups/plans/load";
import { 补计划详情 } from "@/app/(app)/follow-ups/plans/plan-rows";

const 组员 = "e1218_member"; // 组员 A：进了 B 项目组，不是客户负责人也不是项目负责人
const 负责人 = "e1218_owner"; // 客户负责人 B（也是项目负责人）
const 项目负责人 = "e1218_projowner"; // 只是项目负责人 C，不是客户负责人
const 角色: Record<string, string> = { [组员]: "SALES", [负责人]: "SALES", [项目负责人]: "SALES" };
let 客户: string;
const 基准 = Date.now();

const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { id, name: id, email: `${id}@x.com`, role: 角色[id], title: "", avatar: null };
  忘掉企业版范围();
  return 以谁的身份(id, fn);
};
const 标题们 = (r: Awaited<ReturnType<typeof 取计划页属性>>) => ({
  待办: r.tasks.map((t) => t.title).sort(),
  计划: r.plans.map((p) => p.subject).sort(),
  已完成: r.done.map((d) => d.标题).sort(),
});

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of Object.keys(角色)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: 角色[id] } });
  await raw.entMember.createMany({ data: [
    { userId: 组员, bizRole: "sales" },
    { userId: 负责人, bizRole: "sales" },
    { userId: 项目负责人, bizRole: "sales" },
  ] });
  客户 = (await raw.customer.create({ data: { name: "QA-组员待办客户", phone: "13800012181", salesOwnerId: 负责人 } })).id;
  const B项目 = (await raw.project.create({ data: { name: "QA-B项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人 } })).id;
  const C项目 = (await raw.project.create({ data: { name: "QA-C项目", customerId: 客户, ownerId: 项目负责人, creatorId: 项目负责人 } })).id;
  await raw.projectMember.create({ data: { projectId: B项目, userId: 组员, inviteStatus: "JOINED" } });
  await raw.projectMember.create({ data: { projectId: C项目, userId: 组员, inviteStatus: "JOINED" } });
  // 项目负责人 C 在 B 项目里也进了组（读范围上看得到这位客户），但他在这位客户上自己负责 C 项目：不算「只是组员」
  await raw.projectMember.create({ data: { projectId: B项目, userId: 项目负责人, inviteStatus: "JOINED" } });
  const 时 = new Date(基准 + 31 * 864e5);
  for (const [o, 名] of [[组员, "A"], [负责人, "B"]] as const) {
    await raw.task.create({ data: { customerId: 客户, ownerId: o, title: `待办-${名}`, dueAt: 时 } });
    await raw.followPlan.create({ data: { customerId: 客户, ownerId: o, subject: `计划-${名}`, method: "PHONE", plannedAt: 时 } });
    await raw.task.create({ data: { customerId: 客户, ownerId: o, title: `已做待办-${名}`, dueAt: 时, done: true, doneAt: new Date(基准) } });
    await raw.followPlan.create({ data: { customerId: 客户, ownerId: o, subject: `已做计划-${名}`, method: "PHONE", plannedAt: 时, done: true, doneAt: new Date(基准) } });
  }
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

describe("E-1218 计划页：组员只见自己名下的", () => {
  it("组员 A：未完成的待办、计划、已完成历史都只有自己的", async () => {
    const r = await 以(组员, () => 取计划页属性(mocks.user as never, {}));
    expect(标题们(r)).toEqual({ 待办: ["待办-A"], 计划: ["计划-A"], 已完成: ["已做待办-A", "已做计划-A"].sort() });
  });
  it("补计划详情（再看 N 条）也不把别人的给组员", async () => {
    const 全 = await raw.task.findMany({ where: { customerId: 客户, done: false }, select: { id: true, title: true } });
    const r = await 以(组员, () => 补计划详情(全.map((t) => `task:${t.id}`)));
    expect(r.tasks.map((t) => t.title)).toEqual(["待办-A"]);
  });
  it("客户页读（带限定的待办、计划查询）组员仍看得到两条，别人的只读", async () => {
    const 待办 = await 以(组员, () => prisma.task.findMany({ where: { customerId: 客户, done: false } }));
    expect(待办.map((t) => t.title).sort()).toEqual(["待办-A", "待办-B"]);
    const 计划 = await 以(组员, () => prisma.followPlan.findMany({ where: { customerId: 客户, done: false } }));
    expect(计划.map((t) => t.subject).sort()).toEqual(["计划-A", "计划-B"]);
  });
});

describe("E-1218 计划页：负责人 / 项目负责人看全部", () => {
  it("客户负责人 B：两位的未完成和已完成都在", async () => {
    const r = await 以(负责人, () => 取计划页属性(mocks.user as never, {}));
    expect(标题们(r)).toEqual({ 待办: ["待办-A", "待办-B"], 计划: ["计划-A", "计划-B"], 已完成: ["已做待办-A", "已做待办-B", "已做计划-A", "已做计划-B"].sort() });
  });
  it("项目负责人 C（不是客户负责人，在 B 项目里也是组员）看全部，哪怕他自己没建", async () => {
    const r = await 以(项目负责人, () => 取计划页属性(mocks.user as never, {}));
    expect(标题们(r).待办).toEqual(["待办-A", "待办-B"]);
    expect(标题们(r).计划).toEqual(["计划-A", "计划-B"]);
  });
});
