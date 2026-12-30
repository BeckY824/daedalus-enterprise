import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
const 当前 = vi.hoisted(() => ({ 我: { id: "r-s1", name: "甲", role: "SALES" } as { id: string; name: string; role: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
/** 1100 位一个事务十来句查询，满载时会超 15 秒；这里钉的是过 999 个参数不报错，事务限时给足 */
vi.mock("@/lib/check-then-write", async (原) => {
  const m = await 原<typeof import("@/lib/check-then-write")>();
  return { ...m, 查完再写: ((fn, 选项 = {}) => m.查完再写(fn, { ...选项, timeout: Math.max(选项.timeout ?? 0, 90_000) })) as typeof m.查完再写 };
});
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 审核通过交接 } from "@/app/(app)/customers/handover-review-actions";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 补内贸线 } from "./helpers/seed-line";

/*
  申请移交 → 接手人确认，1100 位过 999 个参数：
  本人（销售）一次申请 1100 位 → 接手人确认。确认路径里：客户有验证中线索（带「不为空」的 IN）、
  待分配占位的客户、还归他的客户查 + 改负责人，都要按段，不报 P2029
*/
beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
const N = 1100;
const 号 = (i: number) => `r-${String(i).padStart(5, "0")}`;
beforeEach(async () => {
  await resetDb();
  await prisma.user.createMany({ data: [
    { id: "r-mgr", name: "销管", email: "r-mgr@local", password: "x", role: "SALES" },
    { id: "r-s1", name: "甲", email: "r-s1@local", password: "x", role: "SALES" },
    { id: "r-s2", name: "乙", email: "r-s2@local", password: "x", role: "SALES" },
  ] });
  await prisma.entMember.createMany({ data: [{ userId: "r-mgr", bizRole: "sales_mgr" }, { userId: "r-s1", bizRole: "sales", managerId: "r-mgr" }, { userId: "r-s2", bizRole: "sales", managerId: "r-mgr" }] });
  const at = new Date("2026-01-01T00:00:00Z");
  await prisma.customer.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: 号(i), name: `c${i}`, phone: "", salesOwnerId: "r-s1", createdAt: at, updatedAt: at })) });
  await prisma.project.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: `r-p-${i}`, name: `p${i}`, customerId: 号(i), ownerId: "r-s1", creatorId: "r-s1" })) });
  当前.我 = { id: "r-s1", name: "甲", role: "SALES" };
  忘掉企业版范围?.();
  await 补内贸线();
}, 60_000);

it("本人 1100 位申请移交 → 接手人确认：整批换到接手人，名下项目跟着走，不报参数超限", async () => {
  const 申 = await 以谁的身份("r-s1", () => assignSalesOwner(Array.from({ length: N }, (_, i) => 号(i)), "r-s2", null, undefined, { 说明: "测试原因" }));
  expect(申).toMatchObject({ ok: true, updated: 0, 交接中: N, 申请移交: true });
  expect(await prisma.customer.count({ where: { salesOwnerId: "r-s1" } })).toBe(N);
  const h = await prisma.entHandover.findFirstOrThrow();
  // T-1752：本人发起的先是待审核，由直属上级过审后接手人才能确认
  expect(h.status).toBe("待审核");
  当前.我 = { id: "r-mgr", name: "销管", role: "SALES" };
  expect(await 以谁的身份("r-mgr", () => 审核通过交接(h.id, h.toUserId))).toMatchObject({ ok: true });
  当前.我 = { id: "r-s2", name: "乙", role: "SALES" };
  const 确 = await 以谁的身份("r-s2", () => 确认交接(h.id));
  expect(确).toMatchObject({ ok: true });
  expect(await prisma.customer.count({ where: { salesOwnerId: "r-s2" } })).toBe(N);
  expect(await prisma.project.count({ where: { ownerId: "r-s2" } })).toBe(N);
}, 300_000);
