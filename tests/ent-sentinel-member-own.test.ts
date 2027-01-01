/**
 * E-1218 首页 AI 同口径：get_watchlist 的「团队」逾期计划，项目组员只见自己名下的，负责人 / 项目负责人照旧见全部。
 * 真库、真组织架构；时间 = 注入的固定时钟（只假 Date）常量 + 偏移，不依赖真实今天。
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

import { dayjs } from "@/lib/utils";
import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";

const 组员 = "e1218_member"; // 组员 A：进了 B 项目组，不是客户负责人也不是项目负责人
const 负责人 = "e1218_owner"; // 客户负责人 B（也是项目负责人）
const 项目负责人 = "e1218_projowner"; // 只是项目负责人 C，不是客户负责人
const 销管 = "e1218_mgr"; // 销售管理：下属是客户负责人 / 组员
const 下属 = "e1218_sub"; // 销管的实线下属，客户 2 的负责人
const 组员2 = "e1218_member2"; // 进了客户 2 的项目组的组员
const 角色: Record<string, string> = Object.fromEntries([组员, 负责人, 项目负责人, 销管, 下属, 组员2].map((id) => [id, "SALES"]));
let 客户: string;
let 客户2: string;
const 基准 = 1_800_000_000_000; // 注入的固定时钟（毫秒常量），不取真实今天

const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => {
  mocks.user = { id, name: id, email: `${id}@x.com`, role: 角色[id], title: "", avatar: null };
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
  for (const id of Object.keys(角色)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: 角色[id] } });
  await raw.entMember.createMany({ data: [
    { userId: 组员, bizRole: "sales" },
    { userId: 负责人, bizRole: "sales" },
    { userId: 项目负责人, bizRole: "sales" },
    { userId: 销管, bizRole: "sales_mgr" },
    { userId: 下属, bizRole: "sales", managerId: 销管 },
    { userId: 组员2, bizRole: "sales" },
  ] });
  客户 = (await raw.customer.create({ data: { name: "QA-组员待办客户", phone: "13800012181", salesOwnerId: 负责人 } })).id;
  const B项目 = (await raw.project.create({ data: { name: "QA-B项目", customerId: 客户, ownerId: 负责人, creatorId: 负责人 } })).id;
  const C项目 = (await raw.project.create({ data: { name: "QA-C项目", customerId: 客户, ownerId: 项目负责人, creatorId: 项目负责人 } })).id;
  await raw.projectMember.create({ data: { projectId: B项目, userId: 组员, inviteStatus: "JOINED" } });
  await raw.projectMember.create({ data: { projectId: C项目, userId: 组员, inviteStatus: "JOINED" } });
  // 项目负责人 C 在 B 项目里也进了组（读范围上看得到这位客户），但他在这位客户上自己负责 C 项目：不算「只是组员」
  await raw.projectMember.create({ data: { projectId: B项目, userId: 项目负责人, inviteStatus: "JOINED" } });
  // 客户 2：负责人是销管的下属，组员 2 进了组
  客户2 = (await raw.customer.create({ data: { name: "QA-组员待办客户2", phone: "13800012182", salesOwnerId: 下属 } })).id;
  const P2 = (await raw.project.create({ data: { name: "QA-P2项目", customerId: 客户2, ownerId: 下属, creatorId: 下属 } })).id;
  await raw.projectMember.create({ data: { projectId: P2, userId: 组员2, inviteStatus: "JOINED" } });
  const 逾期 = new Date(基准 - 3 * 864e5);
  await raw.followPlan.create({ data: { customerId: 客户, ownerId: 负责人, subject: "计划-B逾期", method: "PHONE", plannedAt: 逾期 } });
  await raw.followPlan.create({ data: { customerId: 客户2, ownerId: 组员2, subject: "计划-M2逾期", method: "PHONE", plannedAt: 逾期 } });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  忘掉企业版范围();
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基准);
  process.env.CRM_ENTERPRISE = "1";
  忘掉企业版范围();
});
afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});


const 逾期客户们 = (items: { kind: string; customerId: string }[]) => items.filter((x) => x.kind === "overdue_plan").map((x) => x.customerId).sort();
const 看团队 = async (id: string) => 以(id, async () => (await import("@/lib/biz-core/sentinel-data")).loadWatchlistPage(dayjs(基准), {}, 0, 50));
const 看自己 = async (id: string) => 以(id, async () => (await import("@/lib/biz-core/sentinel-data")).loadWatchlistPage(dayjs(基准), { ownerId: id }, 0, 50));

describe("E-1218 首页 AI 盯盘（团队范围）逾期计划", () => {
  it("组员 A：别人在这位客户上建的逾期计划不给他", async () => {
    expect(逾期客户们((await 看团队(组员)).items)).toEqual([]);
  });
  it("客户负责人、项目负责人：照旧看到该客户的逾期计划（含别人建的）", async () => {
    expect(逾期客户们((await 看团队(负责人)).items)).toContain(客户);
    expect(逾期客户们((await 看团队(项目负责人)).items)).toContain(客户);
  });
  it("组员 2：自己建的在、对照", async () => {
    expect(逾期客户们((await 看团队(组员2)).items)).toEqual([客户2]);
  });
  it("缓存不串：组员看完、负责人再看，负责人仍有；反过来组员仍没有", async () => {
    await 看团队(组员);
    expect(逾期客户们((await 看团队(负责人)).items)).toContain(客户);
    expect(逾期客户们((await 看团队(组员)).items)).toEqual([]);
  });
  it("「我名下」范围不变（给了 ownerId 本来就只看自己）", async () => {
    expect(逾期客户们((await 看自己(负责人)).items)).toContain(客户);
    expect(逾期客户们((await 看自己(组员)).items)).toEqual([]);
  });
});
