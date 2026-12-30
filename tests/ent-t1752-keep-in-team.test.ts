/**
 * T-1752：转让客户时「原负责人留在项目组」——当场转、走审核确认、撤销。数据全是编的，时钟固定注入。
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
import { assignSalesOwner, 撤销改负责人, 条线撤回转让, 转走项目预览of } from "@/app/(app)/customers/actions";
import { 提异议 } from "@/lib/enterprise/objection";
import { 裁定 } from "@/lib/enterprise/objection-judge";
import { 确认交接, 待确认的交接 } from "@/app/(app)/customers/handover-actions";
import { 审核通过交接 } from "@/app/(app)/customers/handover-review-actions";
import { 审核相关 } from "@/app/(app)/customers/handover-review-read";

const 人们: [string, string, string | null][] = [
  ["sys", "director", null], ["mgr", "sales_mgr", null],
  ["n1", "sales", "mgr"], ["n2", "sales", "mgr"], ["n3", "sales", "mgr"],
];
const 此刻 = new Date(1_700_000_000_000); // 注入的固定时钟
const 早 = new Date(此刻.getTime() - 86400_000);

beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); await prisma.$disconnect(); });
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(此刻);
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.createMany({ data: 人们.map(([id]) => ({ id, name: id, email: `${id}@x`, password: "x", role: "SALES" })) });
  await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, managerId]) => ({ userId, bizRole, managerId })) });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  await prisma.customer.create({ data: { id: "c", name: "名-c", phone: "", salesOwnerId: "n1" } });
}, 60_000);

const 做 = <T>(我: string, 干: () => Promise<T>) => { 当前.我 = { id: 我, name: 我, role: "SALES" }; 忘掉企业版范围(); return 以谁的身份(我, 干); };
const 项目 = (id: string, ownerId: string, customerId = "c", 多 = {}) =>
  prisma.project.create({ data: { id, name: `项目-${id}`, customerId, ownerId, creatorId: ownerId, phase: "商机", node: "痛点挖掘", ...多 } });
const 组 = async (userId: string) => (await prisma.projectMember.findMany({ where: { userId, inviteStatus: "JOINED" }, select: { projectId: true } })).map((m) => m.projectId).sort();
const 转 = (留组?: unknown, ids = ["c"], 到 = "n2") => 做("mgr", () => assignSalesOwner(ids, 到, null, undefined, { 说明: "客户要求换人对接", 留组: 留组 as boolean | undefined }));
const 进组记录 = async () => (await prisma.auditLog.findMany({ where: { action: "assign", entity: "Customer" } })).map((l) => String(typeof l.detail === "string" ? l.detail : JSON.stringify(l.detail))).join();

it("当场转勾了留组：原负责人进自己的项目，同事的待分配项目不进；操作日志记项目编号", async () => {
  await 项目("pj-own", "n1");
  await 项目("pj-wait", "n3", "c", { awaitAssignAt: 早 });
  expect(await 转(true)).toMatchObject({ ok: true });
  expect(await 组("n1")).toEqual(["pj-own"]);
  expect(await 组("n3")).toEqual([]);
  expect(await 进组记录()).toContain('"进项目组":["pj-own"]');
});

it.each([undefined, false, "true", 1])("留组传 %s：不加", async (值) => {
  await 项目("pj-own", "n1");
  expect(await 转(值)).toMatchObject({ ok: true });
  expect(await 组("n1")).toEqual([]);
});

it("勾了留组但没有项目跟着走：照样转成", async () => {
  expect(await 转(true)).toMatchObject({ ok: true, updated: 1 });
  expect(await 组("n1")).toEqual([]);
});

it("一批两位原负责人：各进各的", async () => {
  await prisma.customer.create({ data: { id: "d", name: "名-d", phone: "", salesOwnerId: "n2" } });
  await 项目("pj-c", "n1");
  await 项目("pj-d", "n2", "d");
  expect(await 转(true, ["c", "d"], "n3")).toMatchObject({ ok: true, updated: 2 });
  expect(await 组("n1")).toEqual(["pj-c"]);
  expect(await 组("n2")).toEqual(["pj-d"]);
});

it.each([true, false])("本人发起（留组 %s）：单子、审核行、确认说明带出，接手人确认后按它进组", async (留组) => {
  await 项目("pj-own", "n1");
  expect(await 做("n1", () => assignSalesOwner(["c"], "n2", null, undefined, { 留组 }))).toMatchObject({ ok: true });
  const h = await prisma.entHandover.findFirstOrThrow();
  expect(h.keepInTeam === true).toBe(留组);
  expect((await 做("mgr", () => 审核相关())).等我审核[0].留组).toBe(留组);
  expect((await 做("mgr", () => 审核通过交接(h.id, "n2"))).ok).toBe(true);
  expect(JSON.stringify(await 做("n2", () => 待确认的交接())).includes("原负责人会留在项目组")).toBe(留组);
  expect(await 组("n1")).toEqual([]);
  expect((await 做("n2", () => 确认交接(h.id))).ok).toBe(true);
  expect(await 组("n1")).toEqual(留组 ? ["pj-own"] : []);
  expect((await 进组记录()).includes('"进项目组":["pj-own"]')).toBe(留组);
});

it("撤销转让：这次加进组的去掉，原来就在组里的不动", async () => {
  await 项目("pj-new", "n1");
  await 项目("pj-old", "n1");
  await prisma.projectMember.create({ data: { projectId: "pj-old", userId: "n1", invitedById: "mgr", createdAt: 早 } });
  await 项目("pj-other", "n1");
  const r = await 转(true);
  expect(await 组("n1")).toEqual(["pj-new", "pj-old", "pj-other"]);
  // 转让后别人（不是发起人）请进组的
  await prisma.projectMember.updateMany({ where: { userId: "n1", projectId: "pj-other" }, data: { invitedById: "n3" } });
  expect(await 做("mgr", () => 撤销改负责人([{ id: "c", 值: "n1" }], "n2", r.ok ? r.带过来 : undefined))).toMatchObject({ ok: true });
  expect(await 组("n1")).toEqual(["pj-old", "pj-other"]);
});

it("条线总管理撤回转让：这次加进组的去掉，原来就在组里的不动", async () => {
  await prisma.user.createMany({ data: ["zd", "mn"].map((id) => ({ id, name: id, email: `${id}@x`, password: "x", role: "SALES" })) });
  await prisma.entMember.createMany({ data: [{ userId: "zd", bizRole: "director", line: "内贸" }, { userId: "mn", bizRole: "sales_mgr", line: "内贸" }] });
  await prisma.entMember.updateMany({ where: { userId: { in: ["mgr", "n1", "n2"] } }, data: { line: "内贸" } });
  await prisma.entMember.updateMany({ where: { userId: { in: ["n1", "n2"] } }, data: { managerId: "mn" } });
  await 项目("pj-new", "n1");
  await 项目("pj-old", "n1");
  await prisma.projectMember.create({ data: { projectId: "pj-old", userId: "n1", invitedById: "mn", createdAt: 早 } });
  expect(await 做("mn", () => assignSalesOwner(["c"], "n2", null, undefined, { 说明: "客户要求换人对接", 留组: true }))).toMatchObject({ ok: true });
  expect(await 组("n1")).toEqual(["pj-new", "pj-old"]);
  expect(await 做("zd", () => 条线撤回转让("c", "转错了"))).toMatchObject({ ok: true });
  expect(await 组("n1")).toEqual(["pj-old"]);
});

it("本人发起勾了留组，自己名下没有项目（只有同事的跟着走）：单子不记，审核条不写会留下", async () => {
  await 项目("pj-wait", "n3", "c", { awaitAssignAt: 早 });
  expect(await 做("n1", () => assignSalesOwner(["c"], "n2", null, undefined, { 留组: true }))).toMatchObject({ ok: true });
  expect((await prisma.entHandover.findFirstOrThrow()).keepInTeam).not.toBe(true);
  expect((await 做("mgr", () => 审核相关())).等我审核[0].留组).toBe(false);
});

it("异议裁定撤回：当场转时加进组的去掉；本来在组里的、别人后来请的还在", async () => {
  await prisma.user.create({ data: { id: "zd", name: "zd", email: "zd@x", password: "x", role: "SALES" } });
  await prisma.entMember.create({ data: { userId: "zd", bizRole: "director", line: "内贸" } });
  await prisma.entMember.updateMany({ where: { userId: { in: ["mgr", "n1", "n2", "n3"] } }, data: { line: "内贸" } });
  await prisma.customer.update({ where: { id: "c" }, data: { bizLine: "内贸" } });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  for (const id of ["pj-new", "pj-old", "pj-other"]) await 项目(id, "n1");
  await prisma.projectMember.create({ data: { projectId: "pj-old", userId: "n1", invitedById: "mgr", createdAt: 早 } });
  // 裁定的这位条线总管理不是接手人、原负责人的上级：客户、项目、计划、待办四样都要退得回去（T-1775）
  await prisma.followPlan.create({ data: { id: "jh", customerId: "c", ownerId: "n1", subject: "回访", plannedAt: 此刻, createdAt: 早 } });
  await prisma.task.create({ data: { id: "db", customerId: "c", ownerId: "n1", title: "寄样", dueAt: 此刻, createdAt: 早 } });
  expect(await 转(true)).toMatchObject({ ok: true });
  await prisma.projectMember.updateMany({ where: { userId: "n1", projectId: "pj-other" }, data: { invitedById: "n3" } });
  expect(await 组("n1")).toEqual(["pj-new", "pj-old", "pj-other"]);
  const 行 = await prisma.entTransferObjection.findFirstOrThrow({ where: { kind: "客户" } });
  expect(await 做("n1", () => 提异议({ id: "n1", name: "n1" }, 行.id, "这单我在跟"))).toMatchObject({ ok: true });
  expect(await 做("zd", () => 裁定({ id: "zd", name: "zd", role: "SALES" }, 行.id, "撤回", "确实是原负责人在跟"))).toMatchObject({ ok: true, 结果: "撤回" });
  expect((await prisma.project.findMany({ select: { ownerId: true } })).map((x) => x.ownerId)).toEqual(["n1", "n1", "n1"]);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: "c" } })).salesOwnerId).toBe("n1");
  expect((await prisma.followPlan.findUniqueOrThrow({ where: { id: "jh" } })).ownerId).toBe("n1");
  expect((await prisma.task.findUniqueOrThrow({ where: { id: "db" } })).ownerId).toBe("n1");
  expect(await 组("n1")).toEqual(["pj-old", "pj-other"]);
});

it("随转的同事项目单独提异议：不带这几位的条线总管理裁定撤回，项目真退回去（T-1775）", async () => {
  await prisma.user.create({ data: { id: "zd", name: "zd", email: "zd@x", password: "x", role: "SALES" } });
  await prisma.entMember.create({ data: { userId: "zd", bizRole: "director", line: "内贸" } });
  await prisma.entMember.updateMany({ where: { userId: { in: ["mgr", "n1", "n2", "n3"] } }, data: { line: "内贸" } });
  await prisma.customer.update({ where: { id: "c" }, data: { bizLine: "内贸" } });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  await 项目("pj-solo", "n3", "c", { bizLine: "内贸" });
  expect(await 做("mgr", () => assignSalesOwner(["c"], "n2", null, undefined, { 说明: "客户要求换人对接", 随转: ["pj-solo"] }))).toMatchObject({ ok: true });
  const 行 = await prisma.entTransferObjection.findFirstOrThrow({ where: { kind: "项目" } });
  expect(await 做("n3", () => 提异议({ id: "n3", name: "n3" }, 行.id, "这单我在跟"))).toMatchObject({ ok: true });
  expect(await 做("zd", () => 裁定({ id: "zd", name: "zd", role: "SALES" }, 行.id, "撤回", "确实是原负责人在跟"))).toMatchObject({ ok: true, 结果: "撤回" });
  expect((await prisma.project.findUniqueOrThrow({ where: { id: "pj-solo" } })).ownerId).toBe("n3");
});

const 预览 = (转让框 = true, 换线?: { 确认?: boolean }) => 做("mgr", () => 转走项目预览of(["c"], "n2", 转让框, 换线));

it("预览：原负责人自己有项目跟着走回 可留组；不是转让框不回", async () => {
  await 项目("pj-own", "n1");
  expect(await 预览()).toMatchObject({ 项目数: 1, 可留组: true });
  expect((await 预览(false)).可留组).toBeUndefined();
});

it.each([["只有同事的项目跟着走", 1], ["没有项目", 0]] as const)("预览：%s，不回 可留组", async (_, 数) => {
  if (数) await 项目("pj-wait", "n3", "c", { awaitAssignAt: 早 });
  const 果 = await 预览();
  expect(果.项目数).toBe(数);
  expect(果.可留组).toBeUndefined();
});

it("预览：跨线没确认换线不回 可留组，带确认重取时回", async () => {
  await prisma.entMember.updateMany({ where: { userId: { in: ["mgr", "n1"] } }, data: { line: "内贸" } });
  await prisma.entMember.updateMany({ where: { userId: "n2" }, data: { line: "外贸" } });
  await prisma.customer.update({ where: { id: "c" }, data: { bizLine: "内贸" } });
  await 项目("pj-own", "n1", "c", { bizLine: "内贸" });
  const 前 = await 预览();
  expect(前.项目数).toBe(0);
  expect(前.可留组).toBeUndefined();
  expect(await 预览(true, { 确认: true })).toMatchObject({ 项目数: 1, 可留组: true });
});
