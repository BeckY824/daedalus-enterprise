import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
const 当前 = vi.hoisted(() => ({ 我: { id: "m-dir", name: "总管", role: "SALES" } as { id: string; name: string; role: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
vi.mock("@/lib/check-then-write", async (原) => {
  const m = await 原<typeof import("@/lib/check-then-write")>();
  return { ...m, 查完再写: ((fn, 选项 = {}) => m.查完再写(fn, { ...选项, timeout: Math.max(选项.timeout ?? 0, 90_000) })) as typeof m.查完再写 };
});
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 取全部客户ids, assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 补内贸线 } from "./helpers/seed-line";

/*
  还待分配状态（market-transfer.ts）过 999 个参数：市场成员名下 1100 位客户转给销售 → 撤销。
  带过来项：清待分配（id 大 IN + 客户大 IN）、补方式、转方式；撤销要把三样原样还回
*/
beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
const N = 1100;
const 号 = (i: number) => `m-${String(i).padStart(5, "0")}`;
const 待 = new Date("2026-02-01T00:00:00.000Z");
beforeEach(async () => {
  await resetDb();
  await prisma.user.createMany({ data: ["m-dir", "m-mk", "m-s1", "m-s2"].map((id) => ({ id, name: id, email: `${id}@local`, password: "x", role: "SALES" })) });
  await prisma.entMember.createMany({ data: [{ userId: "m-dir", bizRole: "director" }, { userId: "m-mk", bizRole: "marketing_mgr" }, { userId: "m-s1", bizRole: "sales" }, { userId: "m-s2", bizRole: "sales" }] });
  const at = new Date("2026-01-01T00:00:00Z");
  await prisma.customer.createMany({ data: Array.from({ length: N }, (_, i) => ({ id: 号(i), name: `c${i}`, phone: "", salesOwnerId: "m-mk", createdAt: at, updatedAt: at })) });
  const 项 = (id: string, i: number, extra: { ownerId: string; assignMode?: string | null; awaitAssignAt?: Date }) => ({ id: `${id}-${i}`, name: `${id}${i}`, customerId: 号(i), creatorId: "m-mk", phase: "线索", ...extra });
  // A：市场自己的、没填方式（补方式）；B：市场自己的、暂不分配 + 待分配（转方式 + 清待分配）；C：同事 s1 的待分配（清待分配）
  await prisma.project.createMany({ data: [
    ...Array.from({ length: N }, (_, i) => 项("m-pa", i, { ownerId: "m-mk", assignMode: null })),
    ...Array.from({ length: N }, (_, i) => 项("m-pb", i, { ownerId: "m-mk", assignMode: "暂不分配", awaitAssignAt: 待 })),
    ...Array.from({ length: N }, (_, i) => 项("m-pc", i, { ownerId: "m-s1", awaitAssignAt: 待 })),
  ] });
  当前.我 = { id: "m-dir", name: "总管", role: "SALES" };
  忘掉企业版范围?.();
  await 补内贸线();
}, 60_000);

it("市场成员名下 1100 位转给销售再撤销：带过来项（清待分配 / 补方式 / 转方式）分段不报错，撤销后数据回原样", async () => {
  const 快照 = async () => (await prisma.project.findMany({ orderBy: { id: "asc" }, select: { id: true, ownerId: true, assignMode: true, awaitAssignAt: true } })).map((p) => `${p.id}|${p.ownerId}|${p.assignMode}|${p.awaitAssignAt?.toISOString() ?? ""}`);
  const 前 = await 快照();
  const r = await 以谁的身份("m-dir", () => 取全部客户ids({}));
  if (!r.ok) throw new Error(r.error);
  expect(r.ids.length).toBe(N);
  const 结 = await 以谁的身份("m-dir", () => assignSalesOwner(r.ids, "m-s2", null, undefined, { 说明: "测试原因" }));
  expect(结.ok).toBe(true);
  if (!结.ok || !结.原值) throw new Error("没有原值");
  const 带 = 结.带过来;
  expect((带?.清待分配 ?? []).length).toBeGreaterThan(999);
  expect((带?.补方式 ?? []).length).toBeGreaterThan(999);
  expect((带?.转方式 ?? []).length).toBeGreaterThan(999);
  expect(await prisma.customer.count({ where: { salesOwnerId: "m-s2" } })).toBe(N);
  expect(await prisma.project.count({ where: { awaitAssignAt: { not: null } } })).toBe(0);
  const 撤 = await 以谁的身份("m-dir", () => 撤销改负责人(结.原值!, "m-s2", 结.带过来));
  expect(撤).toMatchObject({ ok: true, updated: N });
  expect(await prisma.customer.count({ where: { salesOwnerId: "m-mk" } })).toBe(N);
  expect(await 快照()).toEqual(前);
}, 300_000);
