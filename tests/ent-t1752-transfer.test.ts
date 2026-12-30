/**
 * T-1752 甲二a：批量、单条转客户接上跨线确认。断言读库里的负责人、标签、操作记录。数据全是编的，不依赖今天。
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
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 市场混批话 } from "@/lib/enterprise/cross-line-transfer";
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
const 拒 = async (r: Awaited<ReturnType<typeof 转>>, 话: string | RegExp) => {
  expect(r.ok).toBe(false);
  if (!r.ok) typeof 话 === "string" ? expect(r.error).toBe(话) : expect(r.error).toMatch(话);
  expect(await 记录()).toEqual([]);
};
/** 内贸人名下一位内贸客户带一个内贸项目，转给外贸人要确认 */
const 一套 = async (尾 = "", 主 = "n1") => { await 客(`c${尾}`, 主, "内贸"); await 项(`p${尾}`, `c${尾}`, 主, "内贸"); return [认客(`c${尾}`, 主, "内贸", "外贸"), 认项(`p${尾}`, 主, "内贸", "外贸")]; };
const 原样 = async (尾 = "", 主 = "n1") => { expect(await 看客(`c${尾}`)).toBe(`${主}/内贸`); expect(await 看项(`p${尾}`)).toBe(`${主}/内贸`); };

it("连点两次：第二次照样放行，不重复记改线", async () => {
  const 确认 = await 一套();
  expect((await 转("sys", ["c"], "w1", 确认)).ok).toBe(true);
  expect(await 转("sys", ["c"], "w1", 确认)).toMatchObject({ ok: true, updated: 0 });
  expect(await 看客("c")).toBe("w1/外贸");
  expect((await 记录()).filter((x) => x.改线)).toHaveLength(1);
});

it("两位上级先后提交同一位：先到为准，后到的整笔不动", async () => {
  const 确认 = await 一套();
  expect((await 转("mgr", ["c"], "w1", 确认)).ok).toBe(true);
  const r = await 转("sys", ["c"], "w2", 确认);
  expect(r).toMatchObject({ ok: false, error: 线已变话 });
  expect(await 看客("c")).toBe("w1/外贸");
  expect(await 看项("p")).toBe("w1/外贸");
  expect((await 记录()).map((x) => x.userId)).toEqual(["mgr"]);
});

it("两位上级同时提交：只成一笔", async () => {
  const 确认 = await 一套();
  const 果 = await Promise.all([转("sys", ["c"], "w1", 确认), 转("sys", ["c"], "w2", 确认)]);
  expect(果.filter((r) => r.ok)).toHaveLength(1);
  const 赢 = 果[0].ok ? "w1" : "w2";
  expect(await 看客("c")).toBe(`${赢}/外贸`);
  expect(await 看项("p")).toBe(`${赢}/外贸`);
  expect(await 记录()).toHaveLength(1);
});

it("提交时标签刚被改（事务开始前一刻）：整批不动", async () => {
  const 确认 = [...await 一套(), ...await 一套("2")];
  当前.插队 = () => prisma.project.update({ where: { id: "p2" }, data: { bizLine: null } });
  await 拒(await 转("sys", ["c", "c2"], "w1", 确认), 线已变话);
  await 原样();
  expect(await 看客("c2")).toBe("n1/内贸");
  expect(await 看项("p2")).toBe("n1/null");
});

it("市场管理发起拒，话对且不露客户名", async () => {
  const 市场 = await 转("mk", ["c"], "w1", await 一套());
  await 拒(市场, /./);
  if (!市场.ok) expect(市场.error).not.toContain("名-c");
  await 原样();
});

const 单们 = () => prisma.entHandover.findMany({ select: { status: true, lineConfirm: true, reviewerId: true } });

it("负责人本人跨线发起：单子待审核、记下选的线，归属和标签先不动", async () => {
  const 确认 = await 一套();
  expect(await 转("n1", ["c"], "w1", 确认)).toMatchObject({ ok: true, 申请移交: true });
  const [单] = await 单们();
  expect(单).toMatchObject({ status: "待审核", reviewerId: "mgr" });
  expect((JSON.parse(单.lineConfirm!) as 线确认[]).map((x) => x.id).sort()).toEqual(["c", "p"]);
  await 原样();
});

it("负责人本人跨线不带确认：不挂单", async () => {
  await 一套();
  expect(await 转("n1", ["c"], "w1")).toMatchObject({ ok: false, error: 缺确认话 });
  expect(await 单们()).toEqual([]);
});

it("系统管理员转自己的：照旧当场转，不挂单", async () => {
  const 确认 = await 一套("", "sys");
  expect((await 转("sys", ["c"], "w1", 确认)).ok).toBe(true);
  expect(await 单们()).toEqual([]);
  expect((await prisma.customer.findUniqueOrThrow({ where: { id: "c" } })).salesOwnerId).toBe("w1");
});

it("条线总管理转自己的：不另审，直接等接手人确认", async () => {
  await prisma.entMember.update({ where: { userId: "n1" }, data: { bizRole: "director" } });
  忘掉企业版范围();
  const 确认 = await 一套();
  expect(await 转("n1", ["c"], "w1", 确认)).toMatchObject({ ok: true, 申请移交: true });
  expect(await 单们()).toMatchObject([{ status: "待确认", reviewerId: null }]);
  await 原样();
});

it("不带确认、线名乱写：一行不写", async () => {
  const 确认 = await 一套();
  await 拒(await 转("sys", ["c"], "w1"), 缺确认话);
  await 拒(await 转("sys", ["c"], "w1", 确认.map((x) => ({ ...x, 新线: "暂不分配" }) as unknown as 线确认)), 线名不认话);
  await 原样();
});

it("客户和接手人外贸、项目内贸：确认后客户项目都外贸，项目跟着走；操作记录带原线新线和确认人", async () => {
  await 客("c", "w1", "外贸"); await 项("p", "c", "w1", "内贸");
  expect((await 转("mgr", ["c"], "w2", [认客("c", "w1", "外贸", "外贸"), 认项("p", "w1", "内贸", "外贸")])).ok).toBe(true);
  expect(await 看客("c")).toBe("w2/外贸");
  expect(await 看项("p")).toBe("w2/外贸");
  const [x] = await 记录();
  expect(x).toMatchObject({ 确认人: "mgr", salesOwnerId: "w2" });
  expect(x.改线).toEqual([{ 种: "客户", id: "c", 原线: "外贸", 新线: "外贸" }, { 种: "项目", id: "p", 原线: "内贸", 新线: "外贸" }]);
});

it("三样外贸、转出人内贸：要确认，确认后转", async () => {
  await 客("c", "n1", "外贸"); await 项("p", "c", "n1", "外贸");
  await 拒(await 转("sys", ["c"], "w1"), 缺确认话);
  expect((await 转("sys", ["c"], "w1", [认客("c", "n1", "外贸", "外贸"), 认项("p", "n1", "外贸", "外贸")])).ok).toBe(true);
  expect(await 看客("c")).toBe("w1/外贸");
  expect(await 看项("p")).toBe("w1/外贸");
});

it("接手人没设线、其余一致：直接放行，不记改线", async () => {
  await 一套();
  expect((await 转("sys", ["c"], "x")).ok).toBe(true);
  expect(await 看客("c")).toBe("x/内贸");
  expect(await 看项("p")).toBe("x/内贸");
  expect((await 记录())[0].改线).toBeUndefined();
});

it("暂不分配：两人同线不问", async () => {
  await 客("c", "n1", "暂不分配"); await 项("p", "c", "n1", "暂不分配");
  expect((await 转("sys", ["c"], "n2")).ok).toBe(true);
  expect(await 看客("c")).toBe("n2/暂不分配");
  expect(await 看项("p")).toBe("n2/暂不分配");
});

it("暂不分配：两人不同线要选", async () => {
  await 客("c", "n1", "暂不分配"); await 项("p", "c", "n1", "暂不分配");
  await 拒(await 转("sys", ["c"], "w1"), 缺确认话);
  expect((await 转("sys", ["c"], "w1", [认客("c", "n1", "暂不分配", "外贸"), 认项("p", "n1", "暂不分配", "外贸")])).ok).toBe(true);
  expect(await 看客("c")).toBe("w1/外贸");
  expect(await 看项("p")).toBe("w1/外贸");
});

it("漏一组整批不转", async () => {
  const 甲 = await 一套(); await 一套("2");
  await 拒(await 转("sys", ["c", "c2"], "w1", 甲), 缺确认话);
  await 原样(); await 原样("2");
});

it("两位一批确认齐了：两位的别线项目都跟着走", async () => {
  const 确认 = [...await 一套(), ...await 一套("2", "n2")];
  expect((await 转("sys", ["c", "c2"], "w1", 确认)).ok).toBe(true);
  for (const 尾 of ["", "2"]) { expect(await 看客(`c${尾}`)).toBe("w1/外贸"); expect(await 看项(`p${尾}`)).toBe("w1/外贸"); }
  expect((await 记录())[0].改线).toHaveLength(4);
});

it("四样全同：和以前一样，不问、不改标签、不记改线", async () => {
  await 一套();
  expect((await 转("sys", ["c"], "n2")).ok).toBe(true);
  expect(await 看客("c")).toBe("n2/内贸");
  expect(await 看项("p")).toBe("n2/内贸");
  expect((await 记录())[0]).not.toHaveProperty("确认人");
});

it.each([1, 2])("整批全是市场的客户又跨线（%i 位）：回旧守卫原来的话，带着确认也不写", async (n) => {
  const ids: string[] = [], 确认: 线确认[] = [];
  for (let i = 0; i < n; i++) { ids.push(await 客(`m${i}`, "mk", "内贸")); 确认.push(认客(`m${i}`, "mk", "内贸", "外贸")); }
  await 拒(await 转("sys", ids, "w1", 确认), /内贸线，接手人是外贸线：负责人只能是同一条业务线的人/);
  for (const id of ids) expect(await 看客(id)).toBe("mk/内贸");
});

it("市场和销售的客户混在一批：回请分开转", async () => {
  const 确认 = await 一套(); await 客("m", "mk", "内贸");
  await 拒(await 转("sys", ["c", "m"], "w1", 确认), 市场混批话);
  await 原样();
  expect(await 看客("m")).toBe("mk/内贸");
});

it("没勾的同事项目：负责人和标签都不动，也不用确认它", async () => {
  const 确认 = await 一套(); await 项("q", "c", "n2", "内贸");
  expect((await 转("sys", ["c"], "w1", 确认)).ok).toBe(true);
  expect(await 看项("q")).toBe("n2/内贸");
  expect(await 看项("p")).toBe("w1/外贸");
});

it("勾了随客户转的同事项目：也要确认，确认后跟着走", async () => {
  const 确认 = await 一套(); await 项("q", "c", "n2", "内贸");
  await 拒(await 转("sys", ["c"], "w1", 确认, ["q"]), 缺确认话);
  expect((await 转("sys", ["c"], "w1", [...确认, 认项("q", "n2", "内贸", "外贸")], ["q"])).ok).toBe(true);
  expect(await 看项("q")).toBe("w1/外贸");
});

it.each([["", ""], ["2 位", "2"]])("中途失败全回滚 %s", async (_, 二) => {
  const 确认 = await 一套(); const ids = ["c"];
  if (二) { 确认.push(...await 一套(二)); ids.push("c2"); }
  当前.坏 = true;
  await expect(转("sys", ids, "w1", 确认)).rejects.toThrow("中途失败");
  await 原样(); if (二) await 原样(二);
  expect(await 记录()).toEqual([]);
});

it("确认的线和接手人的线不同也转，项目也跟着走", async () => {
  await 客("c", "w1", "内贸"); await 项("p", "c", "w1", "内贸");
  expect((await 转("sys", ["c"], "w2", [认客("c", "w1", "内贸", "内贸"), 认项("p", "w1", "内贸", "内贸")])).ok).toBe(true);
  expect(await 看客("c")).toBe("w2/内贸");
  expect(await 看项("p")).toBe("w2/内贸");
});
