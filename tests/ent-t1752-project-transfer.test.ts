/**
 * T-1752 甲三：转项目接跨线确认。断言读库里的负责人、标签。数据全是编的，不依赖今天。
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 当前 = vi.hoisted(() => ({ 我: { id: "sys", name: "sys", role: "SALES" } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 缺确认话, type 线确认 } from "@/lib/enterprise/cross-line-confirm";

type 线 = "内贸" | "外贸";
const 人们: [string, string, 线 | null, string | null][] = [
  ["sys", "director", null, null],
  ["mgr", "sales_mgr", null, null],
  ["n1", "sales", "内贸", "mgr"], ["n2", "sales", "内贸", "mgr"],
  ["w1", "sales", "外贸", "mgr"],
];

beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.createMany({ data: 人们.map(([id]) => ({ id, name: id, email: `${id}@x`, password: "x", role: "SALES" })) });
  await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, line, managerId]) => ({ userId, bizRole, line, managerId })) });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  await prisma.customer.create({ data: { id: "c", name: "名-c", phone: "", salesOwnerId: "n1", bizLine: "内贸" } });
  await prisma.project.create({ data: { id: "p", name: "p", customerId: "c", ownerId: "n1", creatorId: "n1", bizLine: "内贸", phase: "商机", node: "痛点挖掘" } });
}, 60_000);

const 改 = (我: string, patch: Parameters<typeof 编辑项目>[1]) => {
  当前.我 = { id: 我, name: 我, role: "SALES" };
  忘掉企业版范围();
  return 以谁的身份(我, () => 编辑项目("p", patch));
};
const 确认 = (新线: 线): 线确认[] => [{ 种: "项目", id: "p", 原负责人: "n1", 原线: "内贸", 新线 }];
const 看 = async () => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: "p" } });
  const c = await prisma.customer.findUniqueOrThrow({ where: { id: "c" } });
  return `${p.ownerId}/${p.bizLine} ${c.salesOwnerId}/${c.bizLine}`;
};
const 原样 = "n1/内贸 n1/内贸";

it("上级转别线项目：项目标签和负责人都改，客户不动", async () => {
  expect(await 改("mgr", { ownerId: "w1", 确认: 确认("外贸") })).toMatchObject({ ok: true });
  expect(await 看()).toBe("w1/外贸 n1/内贸");
});

it("负责人本人跨线转项目：进待审核，负责人和标签都不动（T-1777）", async () => {
  expect(await 改("n1", { ownerId: "w1", 确认: 确认("外贸") })).toMatchObject({ ok: true, 移交: "待审核" });
  expect(await 看()).toBe(原样);
  expect(await prisma.entHandover.count({ where: { status: "待审核", fromUserId: "n1", toUserId: "w1" } })).toBe(1);
});

it("不带确认：拒", async () => {
  expect(await 改("mgr", { ownerId: "w1" })).toMatchObject({ ok: false, error: 缺确认话 });
  expect(await 看()).toBe(原样);
});

it("同一次改线又换人、不带确认：拒", async () => {
  expect(await 改("sys", { ownerId: "w1", 业务线: "外贸" })).toMatchObject({ ok: false, error: 缺确认话 });
  expect(await 看()).toBe(原样);
});

it("公海里的项目照旧守卫", async () => {
  await prisma.project.update({ where: { id: "p" }, data: { pooledAt: new Date(0), ownerId: "" } });
  const r = await 改("sys", { ownerId: "w1" });
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error).not.toBe(缺确认话);
  expect(await 看()).toBe("/内贸 n1/内贸");
});

it("四样全同：上级不带确认直接转", async () => {
  expect(await 改("mgr", { ownerId: "n2" })).toMatchObject({ ok: true });
  expect(await 看()).toBe("n2/内贸 n1/内贸");
});

it("四样全同、负责人本人转：不用选业务线，进待审核（T-1777）", async () => {
  expect(await 改("n1", { ownerId: "n2" })).toMatchObject({ ok: true, 移交: "待审核" });
  expect(await 看()).toBe(原样);
});
