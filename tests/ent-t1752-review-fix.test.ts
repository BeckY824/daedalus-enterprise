/**
 * T-1752：转让先审核补漏掉的用例（换接手人、市场成员发起、没有直属上级、看不到的项目、审核人改线）。数据全是编的，时钟固定注入。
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
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 改接手人 } from "@/app/(app)/customers/handover-actions";
import { 审核通过交接, 审核驳回交接 } from "@/app/(app)/customers/handover-review-actions";
import { 审核相关 } from "@/app/(app)/customers/handover-review-read";
import { 跨线预看 } from "@/lib/enterprise/cross-line-preview";
import type { 线确认 } from "@/lib/enterprise/cross-line-confirm";

type 线 = "内贸" | "外贸";
// [编号, 业务角色, 业务线, 直属上级, 虚线上级]
const 人们: [string, string, 线 | null, string | null, string | null][] = [
  ["sys", "director", null, null, null],
  ["dn", "director", "内贸", null, null], ["dn2", "director", "内贸", null, null], ["dw", "director", "外贸", null, null],
  ["mgr", "sales_mgr", null, null, null],
  ["n1", "sales", "内贸", "mgr", null], ["n2", "sales", "内贸", "mgr", null], ["n3", "sales", "内贸", null, "dw"],
  ["w1", "sales", "外贸", "mgr", null], ["w2", "sales", "外贸", "mgr", null],
  ["mk", "market_mgr", null, null, null],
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
  await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, line, managerId, dottedManagerId]) => ({ userId, bizRole, line, managerId, dottedManagerId })) });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
}, 60_000);

const 客 = (id: string, ownerId: string, bizLine: 线) => prisma.customer.create({ data: { id, name: `名-${id}`, phone: "", salesOwnerId: ownerId, bizLine } });
const 项 = (id: string, customerId: string, ownerId: string, bizLine: 线, 另: { name?: string; awaitAssignAt?: Date } = {}) =>
  prisma.project.create({ data: { id, name: id, customerId, ownerId, creatorId: ownerId, bizLine, phase: "商机", node: "痛点挖掘", ...另 } });
const 身份 = <T,>(我: string, fn: () => Promise<T>) => {
  当前.我 = { id: 我, name: 我, role: "SALES" };
  忘掉企业版范围();
  return 以谁的身份(我, fn);
};
/** 照页面走：先预看，再按预看列出的对象选外贸提交 */
const 转 = async (我: string, 到: string) => {
  const 看 = await 身份(我, () => 跨线预看(到, { 客户: ["c"] }));
  const 确认: 线确认[] = 看.位们.filter((x) => x.需确认).flatMap((x) => x.对象.map((o) => ({ 种: o.种, id: o.id, 原负责人: o.原负责人, 原线: o.原线, 新线: "外贸" as const })));
  return 身份(我, () => assignSalesOwner(["c"], 到, null, undefined, { 说明: "客户要求换人对接", 确认 }));
};
const 单 = () => prisma.entHandover.findFirstOrThrow();
const 过 = async (我: string, 改线?: Parameters<typeof 审核通过交接>[2]) => { const h = await 单(); return 身份(我, () => 审核通过交接(h.id, h.toUserId, 改线)); };
const 看客 = async () => { const c = await prisma.customer.findUniqueOrThrow({ where: { id: "c" } }); return `${c.salesOwnerId}/${c.bizLine}`; };
const 看项 = async (id: string) => { const p = await prisma.project.findUniqueOrThrow({ where: { id } }); return `${p.ownerId}/${p.bizLine}`; };
const 一套 = async (负责人 = "n1") => { await 客("c", 负责人, "内贸"); await 项("pn", "c", 负责人, "内贸"); };
/** 单上确认线按这几条改；没点到的照原样交回 */
const 改线为 = async (改: Record<string, string> = {}) =>
  (JSON.parse((await 单()).lineConfirm!) as 线确认[]).map((x) => ({ 种: x.种, id: x.id, 新线: (改[x.id] ?? x.新线) as 线 }));

it.each([["n2", true], ["w2", false]] as const)("跨线过审的单换接手人为 %s：同线清掉确认线重审，还要确认的拒、单不变", async (到, 能换) => {
  await 一套();
  expect((await 转("n1", "w1")).ok).toBe(true);
  expect((await 过("mgr")).ok).toBe(true);
  const 前 = await 单();
  expect(前).toMatchObject({ status: "待确认", toUserId: "w1" });
  expect(前.lineConfirm).not.toBeNull();
  expect((await 身份("n1", () => 改接手人(前.id, 到))).ok).toBe(能换);
  if (能换) expect(await 单()).toMatchObject({ status: "待审核", toUserId: 到, lineConfirm: null });
  else expect(await 单()).toEqual(前);
  expect([await 看客(), await 看项("pn")]).toEqual(["n1/内贸", "n1/内贸"]);
});

it("市场成员本人发起跨线：拒，客户项目都没挂单", async () => {
  await 一套("mk");
  expect((await 转("mk", "w1")).ok).toBe(false);
  expect(await prisma.entHandover.count()).toBe(0);
  expect([await 看客(), await 看项("pn")]).toEqual(["mk/内贸", "mk/内贸"]);
});

it("没有直属上级、虚线上级是别条线总管理：本线总管理审，别线的看不到、通过和驳回都拒", async () => {
  await 一套("n3");
  expect(await 转("n3", "w1")).toMatchObject({ ok: true, 申请移交: true });
  expect(await 单()).toMatchObject({ status: "待审核", reviewerId: null });
  const 前 = await 单();
  for (const 别人 of ["dw", "sys"]) {
    expect((await 身份(别人, () => 审核相关())).等我审核).toEqual([]);
    expect(await 过(别人)).toEqual({ ok: false, error: "只有这笔移交的审核人能审" });
    expect(await 身份(别人, () => 审核驳回交接(前.id, "测试原因", 前.toUserId))).toEqual({ ok: false, error: "只有这笔移交的审核人能审" });
  }
  expect(await 单()).toEqual(前);
  expect((await 身份("dn", () => 审核相关())).等我审核.map((x) => x.id)).toEqual([前.id]);
  expect((await 过("dn")).ok).toBe(true);
});

it("没有直属上级、也没有本线总管理：落到系统管理员", async () => {
  await prisma.entMember.deleteMany({ where: { userId: { in: ["dn", "dn2"] } } });
  await 一套("n3");
  expect((await 转("n3", "w1")).ok).toBe(true);
  expect((await 身份("dw", () => 审核相关())).等我审核).toEqual([]);
  expect((await 过("dw")).ok).toBe(false);
  expect((await 身份("sys", () => 审核相关())).等我审核).toHaveLength(1);
  expect((await 过("sys")).ok).toBe(true);
});

it("发起人看不到的项目随客户走：审核中的读数和改线通知都不带它的名字和编号", async () => {
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  await 一套();
  await 项("hid-q", "c", "n2", "内贸", { name: "藏起来的项目", awaitAssignAt: 此刻 });
  expect((await 转("n1", "w1")).ok).toBe(true);
  const 发 = (await 身份("n1", () => 审核相关())).我发起的审核中;
  expect(发).toHaveLength(1);
  expect(JSON.stringify(发)).not.toContain("hid-q");
  expect(JSON.stringify(发)).not.toContain("藏起来的项目");
  const 审 = (await 身份("mgr", () => 审核相关())).等我审核;
  expect(审[0].线们).toContainEqual(expect.objectContaining({ id: "hid-q", 名: "藏起来的项目" }));
  expect((await 过("mgr", await 改线为({ "hid-q": "内贸" }))).ok).toBe(true);
  const 信 = await prisma.entNotice.findMany({ where: { userId: "n1", dedupeKey: { contains: "改线" } } });
  expect(信).toHaveLength(1);
  expect(信[0].body).toBe("另有 1 个不在你名下的项目也改了");
  expect(JSON.stringify(信)).not.toContain("hid-q");
  expect(JSON.stringify(信)).not.toContain("藏起来的项目");
});

it.each(["多一个", "少一个", "重复", "线名不认"])("审核人改线%s：拒，单不变", async (种) => {
  await 一套();
  expect((await 转("n1", "w1")).ok).toBe(true);
  const 原 = await 改线为();
  const 坏 = 种 === "多一个" ? [...原, { 种: "项目", id: "没有这个", 新线: "外贸" }]
    : 种 === "少一个" ? 原.slice(1)
    : 种 === "重复" ? [...原, 原[0]]
    : [{ ...原[0], 新线: "暂不分配" }, ...原.slice(1)];
  const 前 = await 单();
  expect(await 过("mgr", 坏 as never)).toEqual({ ok: false, error: "刷新再审" });
  expect(await 单()).toEqual(前);
  expect([await 看客(), await 看项("pn")]).toEqual(["n1/内贸", "n1/内贸"]);
});

it("两位审核人同时点：只成一次，单上是成的那位改的线", async () => {
  await 一套("n3");
  expect((await 转("n3", "w1")).ok).toBe(true);
  const h = await 单();
  const 改们 = [await 改线为({ pn: "内贸" }), await 改线为({ c: "内贸" })];
  const 果 = await Promise.all(["dn", "dn2"].map((我, i) => 身份(我, () => 审核通过交接(h.id, h.toUserId, 改们[i]))));
  expect(果.filter((r) => r.ok)).toHaveLength(1);
  expect(果.find((r) => !r.ok)).toMatchObject({ error: "这条已经处理过了，刷新看看" });
  const 成 = 果.findIndex((r) => r.ok);
  expect(await 单()).toMatchObject({ status: "待确认", reviewerId: ["dn", "dn2"][成] });
  const 线们 = (xs: { id: string; 新线: string }[]) => xs.map((x) => `${x.id}:${x.新线}`).sort();
  expect(线们(JSON.parse((await 单()).lineConfirm!))).toEqual(线们(改们[成]));
});

it("审核人就是接手人、改了线却没接成：单上的线和业务线都不变", async () => {
  await prisma.entMember.update({ where: { userId: "mgr" }, data: { line: "外贸" } });
  await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 1 } });
  invalidateSettingsCache();
  await 客("d", "mgr", "外贸"); await 项("pd", "d", "mgr", "外贸");
  await 一套();
  expect((await 转("n1", "mgr")).ok).toBe(true);
  const 前 = await 单();
  expect(前).toMatchObject({ status: "待审核", reviewerId: "mgr", toUserId: "mgr" });
  const r = await 过("mgr", await 改线为({ c: "内贸", pn: "内贸" }));
  expect(r).toMatchObject({ ok: false, error: expect.stringContaining("单子仍待审核") });
  expect(await 单()).toEqual(前);
  expect([await 看客(), await 看项("pn")]).toEqual(["n1/内贸", "n1/内贸"]);
});
