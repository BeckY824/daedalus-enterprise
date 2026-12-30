/**
 * P-转-21 / 29M（客户 E-584 清单第 3 项）：待分配期间，建档人（占着负责人一格的人）只能看客户和改字段，不能记沟通、不能转让。
 * 客户转让的几个入口（批量转让 assignSalesOwner、编辑页 saveCustomer、就地改 patchCustomer）发起和直接转都拒；
 * 接手人确认生效（确认交接）那一步也拒；分配后（待分配标记清掉）恢复可转；上级直接转别人客户不受影响；放回公海照旧（放回即清标记）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { assignSalesOwner, patchCustomer } from "@/app/(app)/customers/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 审核通过交接 } from "@/app/(app)/customers/handover-review-actions";
import { 待分配不能转让, 待分配转让不能生效, 待分配占位的客户, 占着待分配的项目在内 } from "@/lib/enterprise/await-assign";
import { 补内贸线 } from "./helpers/seed-line";

type 人 = { id: string; role: string };
let 老板: 人, 组长: 人, 销售: 人, 接手: 人, 同事: 人;
let 号 = 0;

async function 建(email: string, role = "SALES"): Promise<人> {
  const u = await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } });
  return { id: u.id, role };
}
const 当 = (p: 人) => { mocks.user = { ...mocks.user, id: p.id, role: p.role, name: p.id }; };
const 客户 = (salesOwnerId: string) =>
  prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId, followStatus: "待跟进" } });
const 归谁 = async (id: string) => (await prisma.customer.findUniqueOrThrow({ where: { id } })).salesOwnerId;
/** 销售自建的新线索、还在等分配：建的人占着负责人一格 */
const 待分配项目 = (customerId: string, ownerId: string) =>
  prisma.project.create({ data: { name: `项目${++号}`, customerId, ownerId, creatorId: ownerId, phase: "线索", node: "线索验证", awaitAssignAt: new Date() } });
const 说明 = { 说明: "测试原因" };
/** T-1752：本人发起的先是待审核，由直属上级过审后才是待确认 */
async function 过审(id: string) {
  const h = await prisma.entHandover.findUniqueOrThrow({ where: { id } });
  expect(h.status).toBe("待审核");
  当(组长);
  expect(await 审核通过交接(id, h.toUserId)).toMatchObject({ ok: true });
}

beforeEach(async () => {
  await resetDb();
  号 = 0;
  老板 = await 建("boss", "ADMIN");
  组长 = await 建("lead", "MANAGER");
  销售 = await 建("sales");
  接手 = await 建("taker");
  同事 = await 建("peer");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 组长.id, bizRole: "sales_mgr" },
      { userId: 销售.id, managerId: 组长.id, bizRole: "sales" },
      { userId: 接手.id, managerId: 组长.id, bizRole: "sales" },
      { userId: 同事.id, managerId: 组长.id, bizRole: "sales" },
    ],
  });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting("enterprise.rule.handover_confirm", false);
  当(销售);
  await 补内贸线();
});
afterEach(() => { vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("待分配期间建档人不能转让客户（P-转-21、29M）", () => {
  it("批量转让 / 申请移交：被拒，不生成交接、负责人不动", async () => {
    const c = await 客户(销售.id);
    await 待分配项目(c.id, 销售.id);
    expect(await assignSalesOwner([c.id], 接手.id, null, undefined, 说明)).toEqual({ ok: false, error: 待分配不能转让 });
    expect(await prisma.entHandover.count()).toBe(0);
    expect(await 归谁(c.id)).toBe(销售.id);
  });

  it("就地改负责人（patchCustomer）同样被拒", async () => {
    const c = await 客户(销售.id);
    await 待分配项目(c.id, 销售.id);
    expect(await patchCustomer(c.id, "salesOwnerId", 接手.id)).toEqual({ ok: false, error: 待分配不能转让 });
    expect(await prisma.entHandover.count()).toBe(0);
    expect(await 归谁(c.id)).toBe(销售.id);
  });

  it("一批里混着一位占位的客户：整批拒，别的也没转", async () => {
    const a = await 客户(销售.id);
    const b = await 客户(销售.id);
    await 待分配项目(b.id, 销售.id);
    expect(await assignSalesOwner([a.id, b.id], 接手.id, null, undefined, 说明)).toEqual({ ok: false, error: 待分配不能转让 });
    expect(await prisma.entHandover.count()).toBe(0);
  });

  it("确认生效也拦：交接发起时还没待分配、确认前客户下又有占位的项目 → 确认被拒，交接留在待确认、负责人不动", async () => {
    const c = await 客户(销售.id);
    expect(await assignSalesOwner([c.id], 接手.id, null, undefined, 说明)).toMatchObject({ ok: true, 交接中: 1 });
    const h = await prisma.entHandover.findFirstOrThrow();
    await 过审(h.id);
    await 待分配项目(c.id, 销售.id);
    当(接手);
    expect(await 确认交接(h.id)).toEqual({ ok: false, error: 待分配转让不能生效 });
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("待确认");
    expect(await 归谁(c.id)).toBe(销售.id);
  });

  it("分配后（待分配标记清掉）恢复可转：能发起，接手人能确认生效", async () => {
    const c = await 客户(销售.id);
    const p = await 待分配项目(c.id, 销售.id);
    expect(await assignSalesOwner([c.id], 接手.id, null, undefined, 说明)).toMatchObject({ ok: false });
    await prisma.project.update({ where: { id: p.id }, data: { awaitAssignAt: null } });
    expect(await assignSalesOwner([c.id], 接手.id, null, undefined, 说明)).toMatchObject({ ok: true, 交接中: 1 });
    const h = await prisma.entHandover.findFirstOrThrow();
    await 过审(h.id);
    当(接手);
    expect(await 确认交接(h.id)).toMatchObject({ ok: true });
    expect(await 归谁(c.id)).toBe(接手.id);
  });

  it("上级直接转别人（占位人）的客户不受影响；系统管理员也一样", async () => {
    const c = await 客户(销售.id);
    await 待分配项目(c.id, 销售.id);
    当(组长);
    expect(await assignSalesOwner([c.id], 接手.id, null, undefined, 说明)).toMatchObject({ ok: true, updated: 1 });
    expect(await 归谁(c.id)).toBe(接手.id);
    const d = await 客户(销售.id);
    await 待分配项目(d.id, 销售.id);
    当(老板);
    expect(await assignSalesOwner([d.id], 同事.id, null, undefined, 说明)).toMatchObject({ ok: true, updated: 1 });
  });

  it("占位的是同事（不是操作人）：客户负责人照常转；待分配占位的客户 只认操作人自己的占位", async () => {
    const c = await 客户(销售.id);
    await 待分配项目(c.id, 同事.id);
    expect([...(await 待分配占位的客户(prisma, 销售.id, [c.id]))]).toEqual([]);
    expect([...(await 待分配占位的客户(prisma, 同事.id, [c.id]))]).toEqual([c.id]);
    expect(await assignSalesOwner([c.id], 接手.id, null, undefined, 说明)).toMatchObject({ ok: true, 交接中: 1 });
  });

  it("进了公海的项目、已删除的项目不算占位", async () => {
    const c = await 客户(销售.id);
    const p = await 待分配项目(c.id, 销售.id);
    await prisma.project.update({ where: { id: p.id }, data: { pooledAt: new Date() } });
    expect((await 待分配占位的客户(prisma, 销售.id, [c.id])).size).toBe(0);
    await prisma.project.update({ where: { id: p.id }, data: { pooledAt: null, deletedAt: new Date() } });
    expect((await 待分配占位的客户(prisma, 销售.id, [c.id])).size).toBe(0);
  });
});

describe("占着待分配的项目在内（客户详情内存版）和 待分配占位的客户 同口径", () => {
  it("各种组合：占位 / 别人占位 / 已分配 / 进公海 / 已删 / 没项目", async () => {
    const c = await 客户(销售.id);
    const 组合 = [
      { 名: "我占着", 建: { ownerId: 销售.id, awaitAssignAt: new Date() }, 要: true },
      { 名: "同事占着", 建: { ownerId: 同事.id, awaitAssignAt: new Date() }, 要: false },
      { 名: "已分配（没标记）", 建: { ownerId: 销售.id, awaitAssignAt: null }, 要: false },
      { 名: "进公海", 建: { ownerId: 销售.id, awaitAssignAt: new Date(), pooledAt: new Date() }, 要: false },
      { 名: "已删", 建: { ownerId: 销售.id, awaitAssignAt: new Date(), deletedAt: new Date() }, 要: false },
    ];
    for (const g of 组合) {
      await prisma.project.deleteMany({ where: { customerId: c.id } });
      await prisma.project.create({ data: { name: g.名, customerId: c.id, creatorId: 销售.id, phase: "线索", node: "线索验证", ...g.建 } });
      const 行 = await prisma.project.findMany({ where: { customerId: c.id }, select: { ownerId: true, awaitAssignAt: true, pooledAt: true, deletedAt: true } });
      const 查库 = (await 待分配占位的客户(prisma, 销售.id, [c.id])).has(c.id);
      expect(占着待分配的项目在内(销售.id, 行), g.名).toBe(查库);
      expect(查库, g.名).toBe(g.要);
    }
    expect(占着待分配的项目在内(销售.id, [])).toBe(false);
  });
});
