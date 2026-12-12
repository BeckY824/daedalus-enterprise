import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {} }));
const 当前 = vi.hoisted(() => ({ 我: { id: "sa-boss", name: "总管理", role: "ADMIN" } as { id: string; name: string; role: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 取全部客户ids, assignSalesOwner } from "@/app/(app)/customers/actions";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 补内贸线 } from "./helpers/seed-line";

/*
  客户页「选择全部 M 位（按当前筛选）」（跨页全选，11-29）：
  - 按页上同一份筛选取全部 id，每段 500 位键集分段（1100 位跨三段不炸、不漏不重）
  - 超过 2000 位不取、提示缩小筛选
  - 只是候选名单：看不到的客户本来就不出；取回的 id 交给 assignSalesOwner 照旧逐条判，无权的整批拒（不放宽）
*/
beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

const 号 = (i: number) => `sa-${String(i).padStart(5, "0")}`;
async function 造(n: number, 负责人: (i: number) => string, 名: (i: number) => string = (i) => `全选客户${i}`) {
  const at = new Date("2026-01-01T00:00:00Z");
  await prisma.customer.createMany({ data: Array.from({ length: n }, (_, i) => ({ id: 号(i), name: 名(i), phone: "", salesOwnerId: 负责人(i), createdAt: at, updatedAt: at })) });
}

beforeEach(async () => {
  await resetDb();
  当前.我 = { id: "sa-boss", name: "总管理", role: "ADMIN" };
  await prisma.user.createMany({ data: [
    { id: "sa-boss", name: "总管理", email: "sa-boss@local", password: "x", role: "ADMIN" },
    { id: "sa-s1", name: "销售甲", email: "sa-s1@local", password: "x", role: "SALES" },
    { id: "sa-s2", name: "销售乙", email: "sa-s2@local", password: "x", role: "SALES" },
  ] });
  await prisma.entMember.createMany({ data: [{ userId: "sa-boss", bizRole: "director" }, { userId: "sa-s1", bizRole: "sales" }, { userId: "sa-s2", bizRole: "sales" }] });
  await 补内贸线();
}, 60_000);

it("1100 位跨三段：总管理按空筛选取全部，不漏不重、按 id 有序", async () => {
  await 造(1100, () => "sa-s1");
  const r = await 取全部客户ids({});
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  expect(r.ids).toHaveLength(1100);
  expect(new Set(r.ids).size).toBe(1100);
  expect(r.ids).toEqual(Array.from({ length: 1100 }, (_, i) => 号(i)));
  expect(r.只读).toBe(0);
}, 60_000);

it("按筛选取：关键词只取匹配的；回收站里的不算", async () => {
  await 造(1100, () => "sa-s1", (i) => (i % 2 === 0 ? `甲组${i}` : `乙组${i}`));
  await prisma.customer.update({ where: { id: 号(0) }, data: { deletedAt: new Date() } });
  const r = await 取全部客户ids({ keyword: "甲组" });
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  expect(r.ids).toHaveLength(549);
  expect(r.ids).not.toContain(号(0));
  expect(r.ids.every((id) => Number(id.slice(3)) % 2 === 0)).toBe(true);
}, 60_000);

it("超过 2000 位不取，提示缩小筛选；正好 2000 位可以取", async () => {
  await 造(2001, () => "sa-s1");
  const 超 = await 取全部客户ids({});
  expect(超).toMatchObject({ ok: false });
  if (!超.ok) expect(超.error).toMatch(/2001 位.*2000 位.*缩小筛选/);
  await prisma.customer.update({ where: { id: 号(2000) }, data: { deletedAt: new Date() } });
  const 满 = await 取全部客户ids({});
  expect(满.ok && 满.ids.length).toBe(2000);
}, 90_000);

it("无权不放宽：销售按页上默认「我负责的」筛选只取到自己的 600 位（可见范围另由限定层管，同列表页）；拿别人的 id 去转让被整批拒、一位没动", async () => {
  await 造(1100, (i) => (i < 600 ? "sa-s1" : "sa-s2"));
  当前.我 = { id: "sa-s1", name: "销售甲", role: "SALES" };
  const r = await 以谁的身份("sa-s1", () => 取全部客户ids({ scope: "mine" } as never));
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  expect(r.ids).toHaveLength(600);
  expect(r.ids.every((id) => Number(id.slice(3)) < 600)).toBe(true);
  expect(r.ids.length).toBeGreaterThan(0);
  const 别人的 = Array.from({ length: 1100 }, (_, i) => 号(i));
  const 拒 = await 以谁的身份("sa-s1", () => assignSalesOwner(别人的, "sa-s2", null, undefined, { 说明: "测试原因" }));
  expect(拒.ok).toBe(false);
  expect(await prisma.customer.count({ where: { salesOwnerId: "sa-s1" } })).toBe(600);
  expect(await prisma.customer.count({ where: { salesOwnerId: "sa-s2" } })).toBe(500);
}, 90_000);

it("取回的 2000 位（每位名下一个项目）交给 assignSalesOwner：总管理直接转，分段不炸、客户和项目都跟着换", async () => {
  await 造(2000, () => "sa-s1");
  await prisma.project.createMany({ data: Array.from({ length: 2000 }, (_, i) => ({ id: `sa-p-${i}`, name: `项目${i}`, customerId: 号(i), ownerId: "sa-s1", creatorId: "sa-s1" })) });
  const r = await 取全部客户ids({});
  if (!r.ok) throw new Error(r.error);
  expect(r.ids).toHaveLength(2000);
  const 结 = await assignSalesOwner(r.ids, "sa-s2", null, undefined, { 说明: "测试原因" });
  expect(结.ok).toBe(true);
  expect(await prisma.customer.count({ where: { salesOwnerId: "sa-s2" } })).toBe(2000);
  expect(await prisma.project.count({ where: { ownerId: "sa-s2" } })).toBe(2000);
}, 180_000);

it("负责人本人一次转 1100 位自己的客户：走申请移交（接手人确认后生效），分段不炸、负责人暂不换", async () => {
  await 造(1100, () => "sa-s1");
  当前.我 = { id: "sa-s1", name: "销售甲", role: "SALES" };
  const r = await 以谁的身份("sa-s1", () => 取全部客户ids({ scope: "mine" } as never));
  if (!r.ok) throw new Error(r.error);
  expect(r.ids).toHaveLength(1100);
  const 结 = await 以谁的身份("sa-s1", () => assignSalesOwner(r.ids, "sa-s2", null, undefined, { 说明: "测试原因" }));
  expect(结.ok).toBe(true);
  expect(await prisma.customer.count({ where: { salesOwnerId: "sa-s1" } })).toBe(1100);
  expect(await prisma.entHandover.count()).toBeGreaterThan(0);
}, 180_000);
