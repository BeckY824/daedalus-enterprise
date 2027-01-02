/**
 * SQLite 单条 SQL 参数上限 999：停用员工 / 离职交接名下过千客户、项目、待办、计划时，
 * 原先 offboard-move / offboard-db 的 in / notIn 一次塞全部 id，报「Query parameter limit exceeded」整笔回滚。
 * 修后按 500 一段（同一事务内）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "甲", email: "a@x", role: "ADMIN", title: "管理员", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { deactivateUser } from "@/actions/member-admin-actions";
import { 交接全部 } from "./helpers/offboard-auto-confirm";
import { 停用分拣 } from "@/lib/biz-core/offboard-db";
import { 离职放进公海 } from "@/lib/enterprise/offboard-move";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则, 默认三态规则 } from "@/lib/project-core/org-rules";
import { 规则 } from "@/lib/biz-core/rules-table";

const N = 1100;
let 甲: string;
let 乙: string;
let 丙: string;

async function 造一千一(owner: string) {
  const 客户ids = Array.from({ length: N }, (_, i) => `c-${owner.slice(-6)}-${i}`);
  await prisma.customer.createMany({
    data: 客户ids.map((id, i) => ({ id, name: `客户${i}`, phone: `139${String(i).padStart(8, "0")}`, salesOwnerId: owner, followStatus: "跟进中" })),
  });
  const 项目ids = 客户ids.map((c, i) => `p-${owner.slice(-6)}-${i}`);
  await prisma.project.createMany({
    data: 客户ids.map((customerId, i) => ({ id: 项目ids[i], name: `项目${i}`, customerId, ownerId: owner, creatorId: owner, phase: "线索", node: "潜客培育" })),
  });
  await prisma.task.createMany({ data: 客户ids.map((customerId, i) => ({ title: `待办${i}`, customerId, ownerId: owner, done: false })) });
  await prisma.followPlan.createMany({ data: 客户ids.map((customerId, i) => ({ customerId, ownerId: owner, done: false, subject: `计划${i}`, plannedAt: new Date(Date.now() + 86400000) })) });
  return { 客户ids, 项目ids };
}

beforeEach(async () => {
  await resetDb();
  甲 = (await prisma.user.create({ data: { email: "jia", name: "甲", title: "", role: "ADMIN", password: "x" } })).id;
  乙 = (await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  丙 = (await prisma.user.create({ data: { email: "bing", name: "丙", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "director" }, { userId: 乙, bizRole: "sales" }, { userId: 丙, bizRole: "sales" }] });
  mocks.user = { ...mocks.user, id: 甲, role: "ADMIN" };
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("名下过千：停用 + 离职交接全部交给", () => {
  it("1100 客户 + 1100 项目 + 待办计划：整笔成功，全部转给接手人", async () => {
    const { 客户ids, 项目ids } = await 造一千一(乙);
    expect(await deactivateUser(乙, "")).toEqual({ ok: true });
    const r = await 交接全部(乙, 丙);
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { salesOwnerId: 丙 } })).toBe(N);
    expect(await prisma.customer.count({ where: { salesOwnerId: 乙 } })).toBe(0);
    expect(await prisma.project.count({ where: { ownerId: 丙, id: { in: 项目ids.slice(0, 400) } } })).toBe(400);
    expect(await prisma.project.count({ where: { ownerId: 乙 } })).toBe(0);
    expect(await prisma.task.count({ where: { ownerId: 丙 } })).toBe(N);
    expect(await prisma.followPlan.count({ where: { ownerId: 丙 } })).toBe(N);
    expect(客户ids.length).toBe(N);
  }, 120000);

  it("三态开 + 线索分配开：1100 客户 + 1100 线索 + 1100 项目走交接全部（当下归零 + 记交接分配 两条路径）", async () => {
    await setSetting("orgRules", { ...默认组织规则, 三态: { ...默认三态规则, 开: true } });
    await setSetting(规则.线索分配.key, true);
    invalidateSettingsCache();
    const { 项目ids } = await 造一千一(乙);
    await prisma.lead.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `l-${i}`, name: `线索${i}`, phone: `137${String(i).padStart(8, "0")}`, ownerId: 乙 })) });
    expect(await deactivateUser(乙, "")).toEqual({ ok: true });
    const r = await 交接全部(乙, 丙);
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.customer.count({ where: { salesOwnerId: 丙 } })).toBe(N);
    expect(await prisma.customer.count({ where: { salesOwnerId: 乙 } })).toBe(0);
    expect(await prisma.lead.count({ where: { ownerId: 丙 } })).toBe(N);
    expect(await prisma.lead.count({ where: { ownerId: 乙 } })).toBe(0);
    expect(await prisma.project.count({ where: { ownerId: 丙, id: { in: 项目ids } } })).toBe(N);
    expect(await prisma.project.count({ where: { ownerId: 乙 } })).toBe(0);
    expect(await prisma.entLeadAssign.count({ where: { toUserId: 丙 } })).toBe(N);
  }, 180000);

  it("停用分拣 + 离职放进公海（底层；企业版入口现拒这种方式）：1100 客户进客户公海 + 1100 项目进线索公海", async () => {
    await 造一千一(乙);
    // 他挂在别人客户上的项目：1100 个，走 进公海项目 那条
    const 别的 = await prisma.customer.create({ data: { name: "别人的", phone: "13911110000", salesOwnerId: 丙 } });
    await prisma.project.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `x-${i}`, name: `别处${i}`, customerId: 别的.id, ownerId: 乙, creatorId: 乙, phase: "线索", node: "潜客培育" })) });
    await prisma.$transaction(async (tx) => {
      const 分 = await 停用分拣(tx, 乙, "公海", true);
      expect(分.进公海项目.length).toBeGreaterThan(999);
      await 离职放进公海(tx, 分, 甲);
    }, { timeout: 120000 });
    expect(await prisma.customerPool.count()).toBe(N);
    expect(await prisma.customer.count({ where: { salesOwnerId: 乙 } })).toBe(0);
    expect(await prisma.project.count({ where: { customerId: 别的.id, pooledAt: { not: null } } })).toBe(N);
  }, 120000);
});

describe("Prisma 纯 in 超 999 是否自己拆批", () => {
  it("findMany / updateMany / deleteMany 各 1100 个 id", async () => {
    await 造一千一(乙);
    const ids = (await prisma.customer.findMany({ select: { id: true } })).map((c) => c.id);
    expect(ids.length).toBe(N);
    const 结果: Record<string, string> = {};
    const 试 = async (名: string, f: () => Promise<unknown>) => { try { await f(); 结果[名] = "ok"; } catch (e) { 结果[名] = String((e as Error).message).split("\n").filter(Boolean).slice(-1)[0].slice(0, 160); } };
    await 试("findMany", () => prisma.customer.findMany({ where: { id: { in: ids } }, select: { id: true } }));
    await 试("count", () => prisma.customer.count({ where: { id: { in: ids } } }));
    await 试("updateMany", () => prisma.customer.updateMany({ where: { id: { in: ids } }, data: { followStatus: "已联系" } }));
    await 试("findMany+and", () => prisma.customer.findMany({ where: { id: { in: ids }, salesOwnerId: 乙 }, select: { id: true } }));
    await 试("deleteMany", () => prisma.customer.deleteMany({ where: { id: { in: ids } } }));
    // 实测结论（Prisma 对「纯 in、不带否定」超 999 自己拆批；带 not / notIn 拆不了、直接报错——见上面几个用例）
    expect(结果).toEqual({ findMany: "ok", count: "ok", updateMany: "ok", "findMany+and": "ok", deleteMany: "ok" });
  }, 120000);
});
