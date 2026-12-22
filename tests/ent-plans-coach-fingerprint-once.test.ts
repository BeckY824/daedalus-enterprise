/**
 * T-0615：日程页 load 里「已结项转手」的轻指纹（projectNodeLog.aggregate 等两句）同一请求内只算一次。
 * 之前 load 里几路并发读者缓存还没写就各算一遍；现在 load 先单独读一次组织（写缓存）再并发。
 * 替身只数 projectNodeLog.aggregate（轻指纹两句之一）；数据编造；时钟固定 new Date(1_700_000_000_000)。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const mocks = vi.hoisted(() => ({ 次数: 0, user: null as unknown as { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-plans-fp-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
// 测试库在临时目录、拿不到真库指纹：换成固定值，让「窗内不碰库」的缓存生效（和线上一样）
vi.mock("@/lib/home-cache", async (orig) => ({ ...(await orig<typeof import("@/lib/home-cache")>()), 库指纹: () => "fp-fixed" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); }, redirect: () => { throw new Error("REDIRECT"); } }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  const 数 = raw.$extends({ query: { projectNodeLog: { aggregate({ args, query }) { mocks.次数++; return query(args); } } } });
  return { prisma: 加上限定(数 as unknown as typeof raw), defaultClient: 数 };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 忘掉已结项转手缓存 } from "@/lib/enterprise/coach-scope-closed";
import { 规则 } from "@/lib/enterprise/rules";
import { 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { 取计划页属性 } from "@/app/(app)/follow-ups/plans/load";

const 现在 = new Date(1_700_000_000_000);
const 角色: Record<string, string> = { fp_admin: "ADMIN", fp_coach: "SALES", fp_a: "SALES" };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntFollowUpMeta", "FollowUpProject", "ProjectMember", "ProjectNodeLog", "Project", "Setting", "Task", "FollowPlan", "FollowUp", "Contact", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  for (const id of Object.keys(角色)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: 角色[id] } });
  await raw.entMember.createMany({ data: [{ userId: "fp_admin", bizRole: "admin" }, { userId: "fp_coach", bizRole: "coach" }, { userId: "fp_a", bizRole: "sales" }] });
  const 设 = (key: string, value: string) => raw.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  await 设(规则.按组织看客户.key, "true");
  await 设(教练范围开关key, "true");
  await 设(教练范围名单key, JSON.stringify({ fp_coach: ["fp_a"] }));
  const 客户 = await raw.customer.create({ data: { name: "QA-指纹客户", phone: "13800006151", salesOwnerId: "fp_a" } });
  for (let i = 0; i < 3; i++) await raw.project.create({ data: { name: `QA-指纹项目${i}`, customerId: 客户.id, ownerId: "fp_a", creatorId: "fp_a", nextStepAt: new Date(现在.getTime() + (i + 1) * 3_600_000) } });
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  忘掉已结项转手缓存();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("T-0615 日程页同一请求内轻指纹只算一次", () => {
  it("系统管理员冷开 load：轻指纹（projectNodeLog.aggregate）只执行一次", async () => {
    mocks.user = { id: "fp_admin", name: "fp_admin", email: "fp_admin@x.com", role: "ADMIN", title: "", avatar: null };
    忘掉企业版范围();
    忘掉已结项转手缓存();
    mocks.次数 = 0;
    const 属性 = await 以谁的身份("fp_admin", () => 取计划页属性(mocks.user as never, {}));
    expect(属性.项目下一步?.length).toBe(3);
    expect(mocks.次数).toBe(1);
  });
});
