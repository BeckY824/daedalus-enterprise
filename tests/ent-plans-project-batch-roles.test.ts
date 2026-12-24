/**
 * T-1071：抽屉 / 计划页点「再看」补取项目下一步，逐业务角色：参数里塞别人的项目 id（含不存在的），
 * 只回本人在整页清单里本来就看得到的那些，行内容和整份下发一字不差。时间用固定毫秒数。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1071-"));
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
import { 合项目 } from "@/lib/plans-project-light";
import { 取计划页属性 } from "@/app/(app)/follow-ups/plans/load";
import { 补计划详情 } from "@/app/(app)/follow-ups/plans/plan-rows";

const 基准 = 1_800_000_000_000;
const 角色们 = ["director", "marketing_mgr", "sales_mgr", "sales", "channel_ops", "project_ops", "admin", "coach", ""] as const;
const 人 = (r: string) => `t1071_${r || "none"}`;
const 下属 = "t1071_sub";
const 全部项目: string[] = [];

const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { id, name: id, email: `${id}@x.com`, role: id === 人("admin") ? "ADMIN" : "SALES", title: "", avatar: null };
  忘掉企业版范围();
  return 以谁的身份(id, fn);
};

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基准);
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "EntBlocker", "FollowUpProject", "ProjectMember", "ProjectContact", "ProjectCustomer", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  const 所有人 = [...角色们.map(人), 下属];
  for (const id of 所有人) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: id === 人("admin") ? "ADMIN" : "SALES" } });
  await raw.entMember.createMany({ data: [
    ...角色们.filter(Boolean).map((r) => ({ userId: 人(r), bizRole: r })),
    { userId: 下属, bizRole: "sales", managerId: 人("sales_mgr") },
  ] });
  // 每人名下一位客户、一个有下一步的项目
  for (const [i, id] of 所有人.entries()) {
    const c = await raw.customer.create({ data: { name: `QA-补取客户${i}`, phone: `1380001071${i}`, salesOwnerId: id } });
    全部项目.push((await raw.project.create({ data: { name: `QA-补取项目${i}`, customerId: c.id, ownerId: id, creatorId: id, nextStepAt: new Date(基准 + 864e5 + i * 60_000), nextStepText: `下一步${i}` } })).id);
  }
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("补取项目下一步：塞别人的 id 只回本来看得到的", () => {
  const 看到数: number[] = [];
  it.each(角色们.map((r) => [r || "没设业务角色", r] as const))("%s", async (_名, r) => {
    const 整 = await 以(人(r), () => 取计划页属性(mocks.user as never, {}));
    const 本来 = new Map(合项目(整.项目下一步!, 整.项目轻).map((x) => [x.id, x]));
    const 补 = await 以(人(r), () => 补计划详情([...全部项目, "nosuchproject"].map((id) => `project:${id}`)));
    const 回 = 补.项目下一步 ?? [];
    expect(回.map((x) => x.id).sort()).toEqual([...本来.keys()].sort());
    for (const x of 回) expect(x).toEqual(本来.get(x.id));
    看到数.push(回.length);
  });
  it("确实收窄过：有角色看得到的少于全部", () => {
    expect(Math.min(...看到数)).toBeLessThan(全部项目.length);
    expect(Math.max(...看到数)).toBe(全部项目.length);
  });
});
