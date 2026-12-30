/**
 * T-1752：负责人本人跨业务线转让，从发起到接手人确认走到底。数据全是编的，时钟固定注入。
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
import { 规则 } from "@/lib/enterprise/rules";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 审核通过交接 } from "@/app/(app)/customers/handover-review-actions";
import { 跨线预看 } from "@/lib/enterprise/cross-line-preview";
import { 看得到的项目 } from "@/lib/enterprise/cross-line-transfer";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";

type 线 = "内贸" | "外贸";
const 人们: [string, string, 线 | null, string | null][] = [
  ["sys", "director", null, null],
  ["mgr", "sales_mgr", null, null],
  ["n1", "sales", "内贸", "mgr"], ["n2", "sales", "内贸", "mgr"],
  ["w1", "sales", "外贸", "mgr"],
];
const 此刻 = new Date(1_700_000_000_000); // 注入的固定时钟

beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); await prisma.$disconnect(); });
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(此刻);
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.createMany({ data: 人们.map(([id]) => ({ id, name: id, email: `${id}@x`, password: "x", role: "SALES" })) });
  await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, line, managerId]) => ({ userId, bizRole, line, managerId })) });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
}, 60_000);

const 客 = (id: string, ownerId: string, bizLine: 线) => prisma.customer.create({ data: { id, name: `名-${id}`, phone: "", salesOwnerId: ownerId, bizLine } });
const 项 = (id: string, customerId: string, ownerId: string, bizLine: 线, 另: { name?: string; result?: string; awaitAssignAt?: Date } = {}) =>
  prisma.project.create({ data: { id, name: id, customerId, ownerId, creatorId: ownerId, bizLine, phase: "商机", node: "痛点挖掘", ...另 } });
const 身份 = <T,>(我: string, fn: () => Promise<T>) => {
  当前.我 = { id: 我, name: 我, role: "SALES" };
  忘掉企业版范围();
  return 以谁的身份(我, fn);
};
type 预 = Awaited<ReturnType<typeof 跨线预看>>;
const 照选 = (r: 预, 线of: (客户id: string) => 线): 线确认[] =>
  r.位们.filter((x) => x.需确认).flatMap((x) => x.对象.map((o) => ({ 种: o.种, id: o.id, 原负责人: o.原负责人, 原线: o.原线, 新线: 线of(x.客户id) })));
/** 照页面走：先预看，再按预看列出的对象选线提交 */
const 转 = async (我: string, ids: string[], 到: string, 线of: (客户id: string) => 线) => {
  const 看 = await 身份(我, () => 跨线预看(到, { 客户: ids }));
  return 身份(我, () => assignSalesOwner(ids, 到, null, undefined, { 说明: "客户要求换人对接", 确认: 照选(看, 线of) }));
};
const 外贸 = () => "外贸" as const;
const 看客 = async (id: string) => { const c = await prisma.customer.findUniqueOrThrow({ where: { id } }); return `${c.salesOwnerId}/${c.bizLine}`; };
const 看项 = async (id: string) => { const p = await prisma.project.findUniqueOrThrow({ where: { id } }); return `${p.ownerId}/${p.bizLine}`; };
const 单 = () => prisma.entHandover.findFirstOrThrow();
const 单上线 = async () => (JSON.parse((await 单()).lineConfirm ?? "[]") as 线确认[]).map((x) => `${x.id}:${x.新线}`).sort();
const 过 = async (改线?: Parameters<typeof 审核通过交接>[2]) => { const h = await 单(); return 身份("mgr", () => 审核通过交接(h.id, h.toUserId, 改线)); };
const 确认 = async () => { const h = await 单(); return 身份("w1", () => 确认交接(h.id)); };
/** 内贸客户带一个内贸、一个外贸在推进的项目 */
const 一套 = async () => { await 客("c", "n1", "内贸"); await 项("pn", "c", "n1", "内贸"); await 项("pw", "c", "n1", "外贸"); };
const 现状 = async () => [await 看客("c"), await 看项("pn"), await 看项("pw")];
const 原样 = ["n1/内贸", "n1/内贸", "n1/外贸"];

it("本人发起 → 上级审过 → 接手人确认：前两步标签和负责人不动，确认后客户和两个项目按记下的线换", async () => {
  await 一套();
  expect(await 转("n1", ["c"], "w1", 外贸)).toMatchObject({ ok: true, 申请移交: true });
  expect(await 单()).toMatchObject({ status: "待审核", reviewerId: "mgr" });
  expect(await 单上线()).toEqual(["c:外贸", "pn:外贸", "pw:外贸"]);
  expect(await 现状()).toEqual(原样);
  expect(await 过()).toMatchObject({ ok: true });
  expect((await 单()).status).toBe("待确认");
  expect(await 现状()).toEqual(原样);
  expect(await 确认()).toMatchObject({ ok: true });
  expect(await 现状()).toEqual(["w1/外贸", "w1/外贸", "w1/外贸"]);
});

it("几位负责人的客户混着由上级转：当场转，线各按各的，不挂单", async () => {
  await 客("c", "n1", "内贸"); await 项("p", "c", "n1", "内贸"); await 客("d", "n2", "内贸"); await 项("q", "d", "n2", "内贸");
  expect(await 转("mgr", ["c", "d"], "w1", (id) => (id === "c" ? "内贸" : "外贸"))).toMatchObject({ ok: true });
  expect([await 看客("c"), await 看项("p"), await 看客("d"), await 看项("q")]).toEqual(["w1/内贸", "w1/内贸", "w1/外贸", "w1/外贸"]);
  expect(await prisma.entHandover.count()).toBe(0);
});

it("看不到却随客户走的项目：发得出去，单上有它的线；预看只给个数，没有它的名字和编号", async () => {
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  await 客("c", "n1", "内贸"); await 项("pn", "c", "n1", "内贸");
  await 项("hid-q", "c", "n2", "内贸", { name: "藏起来的项目", awaitAssignAt: 此刻 });
  // 前提：发起人确实看不到它
  expect([...await 身份("n1", () => 看得到的项目(prisma, ["c"]))]).not.toContain("hid-q");
  const 看 = await 身份("n1", () => 跨线预看("w1", { 客户: ["c"] }));
  expect(看.位们[0].看不到).toBe(1);
  expect(JSON.stringify(看)).not.toContain("hid-q");
  expect(JSON.stringify(看)).not.toContain("藏起来的项目");
  expect(await 转("n1", ["c"], "w1", 外贸)).toMatchObject({ ok: true, 申请移交: true });
  expect(await 单上线()).toEqual(["c:外贸", "hid-q:外贸", "pn:外贸"]);
  expect(await 看项("hid-q")).toBe("n2/内贸");
});

it.each(["通过", "确认"])("审核期间客户标签被改：%s时拒，一处没写", async (步) => {
  await 一套();
  expect((await 转("n1", ["c"], "w1", 外贸)).ok).toBe(true);
  if (步 === "确认") expect((await 过()).ok).toBe(true);
  await prisma.customer.update({ where: { id: "c" }, data: { bizLine: "暂不分配" } });
  const 前 = await 单();
  const 记录数 = await prisma.auditLog.count();
  expect((await (步 === "确认" ? 确认() : 过())).ok).toBe(false);
  expect(await 单()).toEqual(前);
  expect(await 现状()).toEqual(["n1/暂不分配", "n1/内贸", "n1/外贸"]);
  expect(await prisma.auditLog.count()).toBe(记录数);
});

it("审核人改线后通过、接手人确认：改了的按改后的线，没改的按原选的", async () => {
  await 一套();
  expect((await 转("n1", ["c"], "w1", 外贸)).ok).toBe(true);
  const 改线 = (JSON.parse((await 单()).lineConfirm!) as 线确认[]).map(({ 种, id }) => ({ 种, id, 新线: id === "pn" ? "内贸" as const : "外贸" as const }));
  expect((await 过(改线)).ok).toBe(true);
  expect((await 确认()).ok).toBe(true);
  expect(await 现状()).toEqual(["w1/外贸", "w1/内贸", "w1/外贸"]);
});

it("已有结果的项目：标签不动", async () => {
  await 一套();
  await 项("done", "c", "n1", "内贸", { result: "赢单" });
  expect((await 转("n1", ["c"], "w1", 外贸)).ok).toBe(true);
  expect(await 单上线()).not.toContain("done:外贸");
  expect((await 过()).ok).toBe(true);
  expect((await 确认()).ok).toBe(true);
  expect(await 看客("c")).toBe("w1/外贸");
  expect((await prisma.project.findUniqueOrThrow({ where: { id: "done" } })).bizLine).toBe("内贸");
});
