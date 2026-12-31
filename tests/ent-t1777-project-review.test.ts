/**
 * T-1777 第一笔：客户的移交没走完（待审核、待确认），这位客户名下原负责人自己的项目不许另转。数据全是编的，不依赖今天。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 当前 = vi.hoisted(() => ({ 我: { id: "sys", name: "sys", role: "SALES" } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 分配线索, 自动分配线索 } from "@/app/(app)/leads/assign-actions";
import { 批量转让项目 } from "@/app/(app)/projects/bulk-transfer-actions";
import { 规则 } from "@/lib/enterprise/rules";
import { 不设配额key } from "@/lib/enterprise/lead-assign";
import { 客户移交中项目话 } from "@/lib/enterprise/transfer-recheck";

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
const 看 = async () => (await prisma.project.findUniqueOrThrow({ where: { id: "p" } })).ownerId;
const 挂 = (status: string, from = "n1") => prisma.entHandover.create({ data: { kind: "转让", fromUserId: from, toUserId: "w1", byUserId: from, customerIds: JSON.stringify(["c"]), status } });

for (const status of ["待审核", "待确认"]) {
  it.each(["n1", "mgr", "sys"])(`客户移交${status}：%s 另转这个项目被拦`, async (谁) => {
    await 挂(status);
    expect(await 改(谁, { ownerId: "n2" })).toMatchObject({ ok: false, error: 客户移交中项目话 });
    expect(await 看()).toBe("n1");
  });
}

it("移交已撤回：照常能转", async () => {
  await 挂("已撤回");
  expect(await 改("mgr", { ownerId: "n2" })).toMatchObject({ ok: true });
  expect(await 看()).toBe("n2");
});

for (const status of ["已驳回", "已作废", "已拒收"]) {
  it(`移交${status}：照常能转`, async () => {
    await 挂(status);
    expect(await 改("mgr", { ownerId: "n2" })).toMatchObject({ ok: true });
    expect(await 看()).toBe("n2");
  });
}

it("项目列表批量转：移交中的那个写原因不转，别的照转", async () => {
  await prisma.customer.create({ data: { id: "c2", name: "名-c2", phone: "", salesOwnerId: "n1", bizLine: "内贸" } });
  await prisma.project.create({ data: { id: "p2", name: "p2", customerId: "c2", ownerId: "n1", creatorId: "n1", bizLine: "内贸", phase: "商机", node: "痛点挖掘" } });
  await 挂("待确认");
  当前.我 = { id: "mgr", name: "mgr", role: "SALES" };
  忘掉企业版范围();
  const r = await 以谁的身份("mgr", () => 批量转让项目(["p", "p2"], "n2", { p: "n1", p2: "n1" }));
  expect(r).toEqual({ ok: true, 转了: 1, 没成: [{ 原因: 客户移交中项目话, 个数: 1 }] });
  expect(await 看()).toBe("n1");
  expect((await prisma.project.findUniqueOrThrow({ where: { id: "p2" } })).ownerId).toBe("n2");
});

it("同客户上别人负责的项目不受影响", async () => {
  await prisma.project.update({ where: { id: "p" }, data: { ownerId: "n2" } });
  await 挂("待确认");
  expect(await 改("mgr", { ownerId: "n1" })).toMatchObject({ ok: true });
  expect(await 看()).toBe("n1");
});

it("移交中改项目别的字段照旧", async () => {
  await 挂("待确认");
  expect(await 改("n1", { name: "p2" })).toMatchObject({ ok: true });
});

// 指定分配、自动分配也是换负责人：线索阶段的项目不能借它绕开
const 分 = async (怎么: "指定" | "自动") => {
  当前.我 = { id: "sys", name: "sys", role: "SALES" };
  忘掉企业版范围();
  return 以谁的身份("sys", () => (怎么 === "指定" ? 分配线索({ projectId: "p", toUserId: "n2", line: "内贸" }) : 自动分配线索("p", { 项目: true, 原负责人: "n1" })));
};
describe("线索阶段的项目：指定分配和自动分配", () => {
  beforeEach(async () => {
    await setSetting(规则.线索分配.key, true);
    await setSetting(不设配额key, true);
    invalidateSettingsCache();
    await prisma.project.update({ where: { id: "p" }, data: { phase: "线索", node: "潜客培育" } });
  });
  for (const status of ["待审核", "待确认"]) for (const 怎么 of ["指定", "自动"] as const)
    it(`客户移交${status}：${怎么}分配不换人`, async () => {
      await 挂(status);
      expect(await 分(怎么)).toMatchObject({ ok: false, error: expect.stringContaining("客户正在移交") });
      expect(await 看()).toBe("n1");
    });
  it("指定分配说的是移交那句；撤回移交后能分", async () => {
    const h = await 挂("待确认");
    expect(await 分("指定")).toMatchObject({ ok: false, error: 客户移交中项目话 });
    await prisma.entHandover.update({ where: { id: h.id }, data: { status: "已撤回" } });
    expect(await 分("指定")).toMatchObject({ ok: true });
    expect(await 看()).toBe("n2");
  });
  it("线索公海里的、客户有旧移交：照常能分", async () => {
    await prisma.project.update({ where: { id: "p" }, data: { pooledAt: new Date(1_700_000_000_000) } });
    await 挂("待确认");
    expect(await 分("指定")).toMatchObject({ ok: true });
    expect(await 看()).toBe("n2");
  });
  it("还在待分配的照常能分", async () => {
    await prisma.project.update({ where: { id: "p" }, data: { awaitAssignAt: new Date(1_700_000_000_000) } }); // 注入的固定时钟
    await 挂("待确认");
    expect(await 分("指定")).toMatchObject({ ok: true });
    expect(await 看()).toBe("n2");
  });
});
