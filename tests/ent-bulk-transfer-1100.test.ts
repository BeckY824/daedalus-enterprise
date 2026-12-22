import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
const 当前 = vi.hoisted(() => ({ 我: { id: "q-mgr", name: "销管", role: "SALES" } as { id: string; name: string; role: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
/** 1100 位一个事务十来句查询，满载时会超 15 秒；这里钉的是过 999 个参数不报错，事务限时给足 */
vi.mock("@/lib/check-then-write", async (原) => {
  const m = await 原<typeof import("@/lib/check-then-write")>();
  return { ...m, 查完再写: ((fn, 选项 = {}) => m.查完再写(fn, { ...选项, timeout: Math.max(选项.timeout ?? 0, 90_000) })) as typeof m.查完再写 };
});
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 取全部客户ids, assignSalesOwner, 撤销改负责人, 转走项目预览of } from "@/app/(app)/customers/actions";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";

/*
  转让框 / 撤销过 999 个参数（11-29 opus 审查复现）：
  - 销售管理（有回避）取全部 1100 位 → 转走项目预览（数转走的项目 里带 not 的 IN 不会自动拆，P2029）→ 直接转
  - 转完点撤销：是我刚换的 的大 IN + orderBy 字段没 select，Prisma 拆批合并 panic；followPlan / task 双大 IN
  ids 带项目、计划、待办，逐段分批查写，行数不降
*/
beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
const N = 1100;
const 号 = (i: number) => `q-${String(i).padStart(5, "0")}`;
beforeEach(async () => {
  await resetDb();
  await prisma.user.createMany({ data: [
    { id: "q-mgr", name: "销管", email: "q-mgr@local", password: "x", role: "SALES" },
    { id: "q-s1", name: "甲", email: "q-s1@local", password: "x", role: "SALES" },
    { id: "q-s2", name: "乙", email: "q-s2@local", password: "x", role: "SALES" },
  ] });
  await prisma.entMember.createMany({ data: [{ userId: "q-mgr", bizRole: "sales_mgr", line: "内贸" }, { userId: "q-s1", bizRole: "sales", managerId: "q-mgr", line: "内贸" }, { userId: "q-s2", bizRole: "sales", managerId: "q-mgr", line: "内贸" }] });
  const at = new Date("2026-01-01T00:00:00Z");
  await prisma.customer.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: 号(i), name: `c${i}`, phone: "", salesOwnerId: "q-s1", createdAt: at, updatedAt: at })) });
  for (const who of ["q-mgr", "q-s1"]) {
    await prisma.customer.create({ data: { id: `q-pool-${who}`, name: "公海的", phone: "", salesOwnerId: who } });
    await prisma.customerPool.create({ data: { customerId: `q-pool-${who}` } });
  }
  当前.我 = { id: "q-mgr", name: "销管", role: "SALES" };
  忘掉企业版范围?.();
}, 60_000);

it("销管 1100 位带项目：取全部 → 转让框预览 → 直接转，都不报参数超限", async () => {
  await prisma.project.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `q-p-${i}`, name: `p${i}`, customerId: 号(i), ownerId: "q-s1", creatorId: "q-s1" })) });
  const r = await 以谁的身份("q-mgr", () => 取全部客户ids({}));
  if (!r.ok) throw new Error(r.error);
  expect(r.ids.length).toBe(N);
  const p = await 以谁的身份("q-mgr", () => 转走项目预览of(r.ids, "q-s2"));
  expect(p.项目数).toBe(N);
  const 结 = await 以谁的身份("q-mgr", () => assignSalesOwner(r.ids, "q-s2", null, undefined, { 说明: "测试原因" }));
  expect(结.ok).toBe(true);
  expect(await prisma.customer.count({ where: { salesOwnerId: "q-s2" } })).toBe(N);
  expect(await prisma.project.count({ where: { ownerId: "q-s2" } })).toBe(N);
}, 240_000);

it("销管 1100 位带项目、计划、待办：直接转后撤销，整批还回、项目计划待办跟着还", async () => {
  await prisma.project.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `q-p-${i}`, name: `p${i}`, customerId: 号(i), ownerId: "q-s1", creatorId: "q-s1" })) });
  const 后 = new Date(Date.now() + 86400_000);
  await prisma.followPlan.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `q-f-${i}`, subject: `f${i}`, plannedAt: 后, customerId: 号(i), ownerId: "q-s1" })) });
  await prisma.task.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `q-t-${i}`, title: `t${i}`, customerId: 号(i), ownerId: "q-s1" })) });
  const r = await 以谁的身份("q-mgr", () => 取全部客户ids({}));
  if (!r.ok) throw new Error(r.error);
  const 结 = await 以谁的身份("q-mgr", () => assignSalesOwner(r.ids, "q-s2", null, undefined, { 说明: "测试原因" }));
  expect(结.ok).toBe(true);
  if (!结.ok || !结.原值) throw new Error("没有原值");
  const 撤 = await 以谁的身份("q-mgr", () => 撤销改负责人(结.原值!, "q-s2", 结.带过来));
  expect(撤).toMatchObject({ ok: true, updated: N });
  expect(await prisma.customer.count({ where: { salesOwnerId: "q-s1", pool: null, id: { startsWith: "q-0" } } })).toBe(N);
  expect(await prisma.project.count({ where: { ownerId: "q-s1" } })).toBe(N);
  expect(await prisma.followPlan.count({ where: { ownerId: "q-s1" } })).toBe(N);
  expect(await prisma.task.count({ where: { ownerId: "q-s1" } })).toBe(N);
}, 300_000);

it("销管 1100 位名下都带线索公海项目：直接转后大批量撤销，公海项目放回线索公海、整批还回", async () => {
  await prisma.project.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `q-pp-${i}`, name: `pp${i}`, customerId: 号(i), ownerId: "", creatorId: "q-s1", phase: "线索", pooledAt: new Date("2026-01-02T00:00:00Z") })) });
  const r = await 以谁的身份("q-mgr", () => 取全部客户ids({}));
  if (!r.ok) throw new Error(r.error);
  const 结 = await 以谁的身份("q-mgr", () => assignSalesOwner(r.ids, "q-s2", null, undefined, { 说明: "测试原因" }));
  expect(结.ok).toBe(true);
  if (!结.ok || !结.原值) throw new Error("没有原值");
  expect((结.带过来?.公海项目 ?? []).length).toBe(N);
  expect(await prisma.project.count({ where: { pooledAt: null, ownerId: "q-s2" } })).toBe(N);
  const 撤 = await 以谁的身份("q-mgr", () => 撤销改负责人(结.原值!, "q-s2", 结.带过来));
  expect(撤).toMatchObject({ ok: true, updated: N });
  expect(await prisma.customer.count({ where: { salesOwnerId: "q-s1", pool: null, id: { startsWith: "q-0" } } })).toBe(N);
  expect(await prisma.project.count({ where: { pooledAt: { not: null } } })).toBe(N);
}, 300_000);

it("转让框「自动分配」（还没挑人，新负责人 = 空串）带项目 1100 位：预览同样分段不报错、数对", async () => {
  await prisma.project.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `q-p-${i}`, name: `p${i}`, customerId: 号(i), ownerId: "q-s1", creatorId: "q-s1" })) });
  const r = await 以谁的身份("q-mgr", () => 取全部客户ids({}));
  if (!r.ok) throw new Error(r.error);
  const p = await 以谁的身份("q-mgr", () => 转走项目预览of(r.ids, ""));
  expect(p.项目数).toBe(N);
});

it("取全部：移交中的客户先剔掉并计入「无权」；条件字段里塞对象整个拒绝（不当筛选用，也不当没传照选）", async () => {
  await prisma.entHandover.create({ data: { kind: "转让", fromUserId: "q-s1", toUserId: "q-s2", byUserId: "q-s1", customerIds: JSON.stringify([号(0), 号(1), 号(2)]) } });
  const r = await 以谁的身份("q-mgr", () => 取全部客户ids({}));
  if (!r.ok) throw new Error(r.error);
  expect(r.ids.length).toBe(N - 3);
  expect(r.ids).not.toContain(号(0));
  expect(r.无权).toBe(3);
  // keyword 传成对象：T-0171 起认不出的条件整个拒绝，不会让 Prisma 把对象当 where 片段，也不会丢掉它把全部都选上
  const 注 = await 以谁的身份("q-mgr", () => 取全部客户ids({ keyword: { contains: "c1" }, grade: { not: "x" } } as never));
  expect(注).toEqual({ ok: false, error: "有筛选条件没认出来，没有选。请刷新页面，核对筛选后再选" });
});

it("assignSalesOwner 入口 ids 去重：同一位重复传，只算一位", async () => {
  const 结 = await 以谁的身份("q-mgr", () => assignSalesOwner([号(5), 号(5), 号(6)], "q-s2", null, undefined, { 说明: "测试原因" }));
  expect(结).toMatchObject({ ok: true, updated: 2 });
});
