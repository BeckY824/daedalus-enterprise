/**
 * 教练名单很长（200 人、含 3 个部门）时的读取开销（E-1220 第三段第 2 条）：编造库里造 200 个销售、3 个部门（含一层下级）、600 位客户 / 项目，
 * 纯教练名单 = 3 个部门项 + 若干个人（展开后近 200 人），量列表、计数、详情各花多少毫秒、几句 SQL。
 * 断言用宽松上限（只防「名单一长就退化成每人一句 / 全表扫」的量级问题），实测数字打在输出里。
 */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
process.env.CRM_CROSS_REQ_CACHE = "0";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-coach-long-"));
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
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1`, log: [{ emit: "event", level: "query" }] });
  return { prisma: 加上限定(raw), defaultClient: raw };
});



import { defaultClient as raw, prisma } from "@/lib/prisma";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 教练范围开关key, 教练范围名单key, 部门项 } from "@/lib/enterprise/coach-scope";
import { 能看项目, 权限项目选, 带已加入 } from "@/lib/enterprise/permissions";
import { 读组织 } from "@/lib/enterprise/org";

const 销售们 = Array.from({ length: 200 }, (_, i) => `lg_s${i}`);
const 教练 = "lg_coach", 老板 = "lg_boss";
const 部门们 = ["lg_d1", "lg_d2", "lg_d3"];
const 语句 = { n: 0 };
(raw as unknown as { $on: (e: string, f: () => void) => void }).$on("query", () => { 语句.n += 1; });

/** 跑一件事：回耗时（毫秒）和语句数 */
async function 量<T>(f: () => Promise<T>): Promise<{ 值: T; ms: number; 句: number }> {
  const 前 = 语句.n; const t = performance.now();
  const 值 = await f();
  return { 值, ms: Math.round(performance.now() - t), 句: 语句.n - 前 };
}

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1"; delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "EntBlocker", "ProjectNodeLog", "ProjectMember", "FollowUpProject", "Project", "Setting", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  await raw.$executeRawUnsafe('DELETE FROM "Customer"');
  await raw.$executeRawUnsafe('DELETE FROM "Channel"');
  await raw.$executeRawUnsafe('DELETE FROM "User"');
  const ids = [老板, 教练, ...销售们];
  await raw.user.createMany({ data: ids.map((id) => ({ id, email: `${id}@x.com`, name: id, password: "x", role: id === 教练 ? "ADMIN" : "SALES", active: true })) });
  // 3 个部门：d1、d2 平级，d3 是 d1 的下级；200 个销售按序分进三个部门
  await raw.entDept.createMany({ data: [{ id: 部门们[0], name: "部门一" }, { id: 部门们[1], name: "部门二" }, { id: 部门们[2], name: "部门三", parentId: 部门们[0] }] });
  await raw.entMember.createMany({ data: [
    { userId: 老板, bizRole: "director" }, { userId: 教练, bizRole: "coach" },
    ...销售们.map((id, i) => ({ userId: id, bizRole: "sales", deptId: 部门们[i % 3] })),
  ] });
  const 客户们 = Array.from({ length: 600 }, (_, i) => ({ id: `lg_c${i}`, name: `长名单客户${i}`, phone: "", salesOwnerId: 销售们[i % 200] }));
  await raw.customer.createMany({ data: 客户们 });
  await raw.project.createMany({ data: 客户们.map((c, i) => ({ id: `lg_p${i}`, name: `长名单项目${i}`, customerId: c.id, ownerId: c.salesOwnerId, creatorId: c.salesOwnerId, phase: "线索", node: "线索验证" })) });
  await raw.setting.createMany({ data: [
    { key: 规则.按组织看客户.key, value: "true" },
    { key: 教练范围开关key, value: "true" },
    // 3 个部门项 + 20 个个人（个人和部门成员有重叠，展开时去重）
    { key: 教练范围名单key, value: JSON.stringify({ [教练]: [...部门们.map(部门项), ...销售们.slice(0, 20)] }) },
  ] });
  invalidateSettingsCache(); 忘掉企业版范围();
}, 120_000);
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("长名单（200 人、3 个部门）", () => {
  it("名单展开后覆盖全部 200 个销售；列表、计数、详情都只在毫秒级、语句数是个位数到十几句，和名单人数无关", async () => {
    const org = await 读组织();
    expect(org?.教练范围?.get(教练)?.length).toBe(200);
    const 我 = { id: 教练, name: 教练, email: "", role: "ADMIN", title: "", avatar: null };
    忘掉企业版范围();
    // 第一次含读组织 + 展开部门（冷）；第二次起组织在缓存里（热）
    const 冷 = await 量(() => 以谁的身份(教练, () => prisma.customer.count()));
    expect(冷.值).toBe(600);
    const 数 = await 量(() => 以谁的身份(教练, () => prisma.customer.count()));
    const 列表 = await 量(() => 以谁的身份(教练, () => prisma.customer.findMany({ take: 20, orderBy: { createdAt: "desc" }, select: { id: true, name: true } })));
    expect(列表.值).toHaveLength(20);
    const 项目数 = await 量(() => 以谁的身份(教练, () => prisma.project.count()));
    expect(项目数.值).toBe(600);
    const 详情 = await 量(() => 以谁的身份(教练, async () => {
      const p = await prisma.project.findUnique({ where: { id: "lg_p7" }, select: 权限项目选 });
      return p ? 能看项目(我 as never, 带已加入({ ...p, id: "lg_p7" }), await 读组织()) : null;
    }));
    expect(详情.值).toBeTruthy();
    console.log(`[长名单 200 人 / 3 部门 / 600 客户] 冷读(含展开部门) ${冷.ms}ms ${冷.句}句；计数 ${数.ms}ms ${数.句}句；列表前 20 ${列表.ms}ms ${列表.句}句；项目计数 ${项目数.ms}ms ${项目数.句}句；详情判定 ${详情.ms}ms ${详情.句}句`);
    for (const x of [数, 列表, 项目数, 详情]) { expect(x.ms).toBeLessThan(2000); expect(x.句).toBeLessThanOrEqual(15); }
    expect(冷.句).toBeLessThanOrEqual(40);
  });
});
