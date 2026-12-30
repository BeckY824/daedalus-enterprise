/**
 * T-1752 第 1 轮审查补的用例：改过线的撤销、条线撤回整批拒且一行不写；两条线一批、项目改给两边都做的人照常。断言读库里的负责人、标签、操作记录。数据全是编的，不依赖今天。
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 当前 = vi.hoisted(() => ({ 我: { id: "sys", name: "sys", role: "SALES" }, 插队: null as null | (() => Promise<unknown>), 坏: false }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
// 插队 = 事务外那道核过之后、事务开始之前别人改了库
vi.mock("@/lib/check-then-write", async (原) => {
  const m = await 原<typeof import("@/lib/check-then-write")>();
  return { ...m, 查完再写: (async (fn, 选项) => { const f = 当前.插队; 当前.插队 = null; await f?.(); return m.查完再写(fn, 选项); }) as typeof m.查完再写 };
});
// 坏 = 事务里最后一步出错
vi.mock("@/lib/enterprise/cust-status-undo", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/cust-status-undo")>();
  return { ...m, 原状态记到出公海痕: (async (...a) => { if (当前.坏) throw new Error("中途失败"); return m.原状态记到出公海痕(...a); }) as typeof m.原状态记到出公海痕 };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { assignSalesOwner, 撤销改负责人, 条线撤回转让 } from "@/app/(app)/customers/actions";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 请上级转话, 市场混批话 } from "@/lib/enterprise/cross-line-transfer";
import { 跨线转的 } from "@/lib/enterprise/cross-line-changed";
import { 缺确认话, 线已变话, 线名不认话, type 线确认 } from "@/lib/enterprise/cross-line-confirm";

type 线 = "内贸" | "外贸";
const 人们: [string, string, 线 | null, string | null][] = [
  ["sys", "director", null, null],
  ["mgr", "sales_mgr", null, null],
  ["mk", "marketing_mgr", null, null],
  ["n1", "sales", "内贸", "mgr"], ["n2", "sales", "内贸", "mgr"],
  ["w1", "sales", "外贸", "mgr"], ["w2", "sales", "外贸", "mgr"],
  ["x", "sales", null, "mgr"],
];

beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
beforeEach(async () => {
  当前.插队 = null; 当前.坏 = false;
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.createMany({ data: 人们.map(([id]) => ({ id, name: id, email: `${id}@x`, password: "x", role: "SALES" })) });
  await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, line, managerId]) => ({ userId, bizRole, line, managerId })) });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
}, 60_000);

const 客 = async (id: string, ownerId: string, bizLine: string | null) => { await prisma.customer.create({ data: { id, name: `名-${id}`, phone: "", salesOwnerId: ownerId, bizLine } }); return id; };
const 项 = async (id: string, customerId: string, ownerId: string, bizLine: string | null) => { await prisma.project.create({ data: { id, name: id, customerId, ownerId, creatorId: ownerId, bizLine, phase: "商机", node: "痛点挖掘" } }); return id; };
const 转 = (我: string, ids: string[], 到: string, 确认?: 线确认[], 随转?: string[]) => {
  当前.我 = { id: 我, name: 我, role: "SALES" };
  忘掉企业版范围();
  return 以谁的身份(我, () => assignSalesOwner(ids, 到, null, undefined, { 说明: "客户要求换人对接", 确认, 随转 }));
};
const 认客 = (id: string, 原负责人: string, 原线: string | null, 新线: 线): 线确认 => ({ 种: "客户", id, 原负责人, 原线, 新线 });
const 认项 = (id: string, 原负责人: string, 原线: string | null, 新线: 线): 线确认 => ({ 种: "项目", id, 原负责人, 原线, 新线 });
const 看客 = async (id: string) => { const c = await prisma.customer.findUniqueOrThrow({ where: { id } }); return `${c.salesOwnerId}/${c.bizLine}`; };
const 看项 = async (id: string) => { const p = await prisma.project.findUniqueOrThrow({ where: { id } }); return `${p.ownerId}/${p.bizLine}`; };
const 记录 = async () => (await prisma.auditLog.findMany({ where: { action: "assign", entity: "Customer" } })).map((l) => ({ userId: l.userId, ...JSON.parse(l.detail ?? "{}") as { 改线?: unknown[]; 确认人?: string; salesOwnerId?: string } }));
const 话 = async () => (await prisma.auditLog.findFirstOrThrow({ where: { action: "assign", entity: "Customer" } })).summary;
const 拒 = async (r: Awaited<ReturnType<typeof 转>>, 话: string | RegExp) => {
  expect(r.ok).toBe(false);
  if (!r.ok) typeof 话 === "string" ? expect(r.error).toBe(话) : expect(r.error).toMatch(话);
  expect(await 记录()).toEqual([]);
};
/** 内贸人名下一位内贸客户带一个内贸项目，转给外贸人要确认 */
const 一套 = async (尾 = "", 主 = "n1") => { await 客(`c${尾}`, 主, "内贸"); await 项(`p${尾}`, `c${尾}`, 主, "内贸"); return [认客(`c${尾}`, 主, "内贸", "外贸"), 认项(`p${尾}`, 主, "内贸", "外贸")]; };
const 原样 = async (尾 = "", 主 = "n1") => { expect(await 看客(`c${尾}`)).toBe(`${主}/内贸`); expect(await 看项(`p${尾}`)).toBe(`${主}/内贸`); };


const 撤 = (原: [string, string][], 到: string, r: Awaited<ReturnType<typeof 转>>) => 以谁的身份("sys", () => 撤销改负责人(原.map(([id, 值]) => ({ id, 值 })), 到, r.ok ? r.带过来 : undefined));
/** 库里和操作记录的快照：被拒时前后应一样 */
const 全貌 = async () => ({
  客户: await prisma.customer.findMany({ select: { id: true, salesOwnerId: true, bizLine: true }, orderBy: { id: "asc" } }),
  项目: await prisma.project.findMany({ select: { id: true, ownerId: true, bizLine: true }, orderBy: { id: "asc" } }),
  记录数: await prisma.auditLog.count(),
});
it("审1 同线转让、标签内改外后撤销：整批拒，一行不写", async () => {
  await 客("c", "w1", "内贸"); await 项("p", "c", "w1", "内贸");
  const r = await 转("sys", ["c"], "w2", [认客("c", "w1", "内贸", "外贸"), 认项("p", "w1", "内贸", "外贸")]);
  expect(r.ok).toBe(true);
  const 前 = await 全貌();
  const u = await 撤([["c", "w1"]], "w2", r);
  expect(u.ok).toBe(false);
  expect([await 看客("c"), await 看项("p")]).toEqual(["w2/外贸", "w2/外贸"]);
  expect(await 全貌()).toEqual(前);
});
it("跨线转、业务线选回原来那条：撤销照样被拒，页面也不给撤销钮；同线转的有钮也撤得了", async () => {
  await 客("c", "n1", "内贸");
  const 认 = [认客("c", "n1", "内贸", "内贸")];
  const r = await 转("sys", ["c"], "w1", 认);
  expect(r.ok).toBe(true);
  expect(await 看客("c")).toBe("w1/内贸");
  expect((await 撤([["c", "n1"]], "w1", r)).ok).toBe(false);
  expect(跨线转的(认)).toBe(true);
  await 客("d", "n1", "内贸");
  const 同 = await 转("sys", ["d"], "n2");
  expect((await 撤([["d", "n1"]], "n2", 同)).ok).toBe(true);
  expect([跨线转的(undefined), 跨线转的([])]).toEqual([false, false]);
});
it("审2 两条线的客户一批转给两边都做的人（没改线），撤销照常", async () => {
  await 客("a", "n1", "内贸"); await 项("pa", "a", "n1", "内贸"); await 客("b", "w1", "外贸"); await 项("pb", "b", "w1", "外贸");
  const r = await 转("sys", ["a", "b"], "x");
  expect(r.ok).toBe(true);
  const u = await 撤([["a", "n1"], ["b", "w1"]], "x", r);
  expect(u.ok).toBe(true);
});
it("审3 条线总管理撤回改过线的转让：整批拒，一行不写", async () => {
  await prisma.user.create({ data: { id: "zn", name: "zn", email: "zn@x", password: "x", role: "SALES" } });
  await prisma.entMember.create({ data: { userId: "zn", bizRole: "director", line: "外贸" } });
  await prisma.entMember.update({ where: { userId: "mgr" }, data: { line: "外贸" } });
  await 客("c", "w1", "内贸");
  const r = await 转("mgr", ["c"], "w2", [认客("c", "w1", "内贸", "外贸")]);
  expect(r.ok).toBe(true);
  当前.我 = { id: "zn", name: "zn", role: "SALES" }; 忘掉企业版范围();
  const 前 = await 全貌();
  const u = await 以谁的身份("zn", () => 条线撤回转让("c", "转错了"));
  expect(u.ok).toBe(false);
  expect(await 看客("c")).toBe("w2/外贸");
  expect(await 全貌()).toEqual(前);
});
it("移交、接手人确认转成的改过线：条线总管理撤回整批拒，一行不写", async () => {
  await prisma.user.create({ data: { id: "zn", name: "zn", email: "zn@x", password: "x", role: "SALES" } });
  await prisma.entMember.create({ data: { userId: "zn", bizRole: "director", line: "外贸" } });
  await prisma.entMember.update({ where: { userId: "mgr" }, data: { line: "外贸" } });
  await 客("c", "w1", "内贸");
  await prisma.entHandover.create({ data: { id: "h", kind: "转让", fromUserId: "w1", toUserId: "w2", byUserId: "mgr", customerIds: '["c"]', counts: "{}", lineConfirm: JSON.stringify([认客("c", "w1", "内贸", "外贸")]) } });
  当前.我 = { id: "w2", name: "w2", role: "SALES" }; 忘掉企业版范围();
  expect(await 以谁的身份("w2", () => 确认交接("h"))).toMatchObject({ ok: true });
  expect(await 看客("c")).toBe("w2/外贸");
  当前.我 = { id: "zn", name: "zn", role: "SALES" }; 忘掉企业版范围();
  const 前 = await 全貌();
  const u = await 以谁的身份("zn", () => 条线撤回转让("c", "转错了"));
  expect(u).toEqual({ ok: false, error: "这次转让改过业务线，撤不了；要改回请再转一次（客户页「客户转让」）" });
  expect(await 看客("c")).toBe("w2/外贸");
  expect(await 全貌()).toEqual(前);
});
it("审4 上级把项目转给两边都做的人，线都一致", async () => {
  await 客("c", "n1", "内贸"); await 项("p", "c", "n1", "内贸");
  当前.我 = { id: "mgr", name: "mgr", role: "SALES" }; 忘掉企业版范围();
  const u = await 以谁的身份("mgr", () => 编辑项目("p", { ownerId: "x" }));
  expect(u.ok).toBe(true);
});
it("改线同时转给两边都做的人：按确认的线写，操作记录写明改了哪条线", async () => {
  await 客("c", "n1", "外贸"); await 项("p", "c", "n1", "内贸");
  const r = await 转("sys", ["c"], "x", [认客("c", "n1", "外贸", "外贸"), 认项("p", "n1", "内贸", "外贸")]);
  expect(r.ok).toBe(true);
  expect([await 看客("c"), await 看项("p")]).toEqual(["x/外贸", "x/外贸"]);
  // 客户那一项只是确认、没改线，不算进话里
  expect(await 话()).toContain("，业务线由内贸改为外贸");
  expect(await 话()).not.toContain("由外贸改为");
});
it("只确认、线都没改：操作记录不加业务线那句", async () => {
  await 客("c", "n1", "内贸");
  const r = await 转("sys", ["c"], "w1", [认客("c", "n1", "内贸", "内贸")]);
  expect(r.ok).toBe(true);
  expect(await 话()).not.toContain("业务线由");
});
