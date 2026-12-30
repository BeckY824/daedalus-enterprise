/**
 * T-1752：交接条上审核相关的读数（等我审核、我发起的审核中、我被驳回的）。数据全是编的，时钟固定注入。
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
const 当前 = vi.hoisted(() => ({ 我: { id: "sys", name: "sys", role: "SALES" } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));
const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<unknown>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) 记.句.push(e.query); });
      记.们.add(this);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 是连接探测, 都等齐 } from "./query-log";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 移交作废天数 } from "@/lib/enterprise/handover-expire-days";
import { 审核相关 } from "@/app/(app)/customers/handover-review-read";

const 人们: [string, string, string | null][] = [
  ["sys", "director", null], ["sys2", "director", null], ["mgr", "sales_mgr", null], ["mgr2", "sales_mgr", null],
  ["n1", "sales", "mgr"], ["n2", "sales", "mgr"],
];
const 此刻 = new Date(1_700_000_000_000); // 注入的固定时钟
const 天前 = (n: number) => new Date(此刻.getTime() - n * 24 * 3_600_000);

beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); await prisma.$disconnect(); });
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(此刻);
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.createMany({ data: 人们.map(([id]) => ({ id, name: `名${id}`, email: `${id}@x`, password: "x", role: "SALES" })) });
  await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, managerId]) => ({ userId, bizRole, managerId })) });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  await prisma.customer.create({ data: { id: "c", name: "名-c", phone: "", salesOwnerId: "n1" } });
}, 60_000);

const 单 = (id = "h", 多 = {}) => prisma.entHandover.create({ data: { id, kind: "转让", fromUserId: "n1", toUserId: "n2", byUserId: "n1", customerIds: JSON.stringify(["c"]), status: "待审核", reviewerId: "mgr", reason: "编的理由", createdAt: 天前(1), ...多 } });
const 看 = (我: string) => { 当前.我 = { id: 我, name: 我, role: "SALES" }; 忘掉企业版范围(); return 以谁的身份(我, () => 审核相关()); };
const 空 = { 等我审核: [], 我发起的审核中: [], 我被驳回的: [] };
const 跨线 = JSON.stringify([{ 种: "客户", id: "c", 原负责人: "n1", 原线: "内贸", 新线: "外贸" }]);

it("我是审核人：进「等我审核」，跨线时带接手人编号和逐条的业务线", async () => {
  await 单("h", { lineConfirm: 跨线 });
  expect(await 看("mgr")).toEqual({ ...空, 等我审核: [{ id: "h", 客户名: "名-c", 从谁: "名n1", 给谁: "名n2", 接手人id: "n2", 线们: [{ 种: "客户", id: "c", 名: "名-c", 原线: "内贸", 新线: "外贸" }], 理由: "编的理由", 留组: false, 审核人名: null, 驳回理由: null, at: 天前(1).toISOString() }] });
});

it("客户和每个项目各一条，原线和选的一样的也列；项目名里的号照客户打码", async () => {
  const 号 = ["139", "0000", "5678"].join("");
  await prisma.customerPool.create({ data: { customerId: "c" } });
  await prisma.project.create({ data: { id: "pj", name: `编的项目${号}`, customerId: "c", ownerId: "n1", creatorId: "n1" } });
  await 单("h", { lineConfirm: JSON.stringify([
    { 种: "客户", id: "c", 原负责人: "n1", 原线: null, 新线: "外贸" },
    { 种: "项目", id: "pj", 原负责人: "n1", 原线: "内贸", 新线: "内贸" },
    { 种: "项目", id: "没了", 原负责人: "n1", 原线: "内贸", 新线: "外贸" },
  ]) });
  const 们 = (await 看("mgr")).等我审核[0].线们;
  expect(们).toMatchObject([
    { 种: "客户", id: "c", 名: "名-c", 原线: null, 新线: "外贸" },
    { 种: "项目", id: "pj", 原线: "内贸", 新线: "内贸" },
    { 种: "项目", id: "没了", 名: "（已删除的项目）" },
  ]);
  expect(们[1].名).toContain("编的项目");
  expect(们[1].名).not.toContain(号);
});

it("同线：线们为空；看不到这位客户的审核人也拿得到客户名", async () => {
  await 单("h", { reviewerId: "mgr2" });
  expect((await 看("mgr2")).等我审核).toMatchObject([{ 客户名: "名-c", 接手人id: "n2", 线们: [] }]);
});

it("不是审核人、不是发起人：三组都空", async () => {
  await 单();
  await 单("r", { status: "已驳回", doneAt: 天前(1) });
  for (const 我 of ["n2", "mgr2", "sys"]) expect(await 看(我)).toEqual(空);
});

it("我发起、待审核：进「审核中」带审核人名", async () => {
  await 单();
  expect(await 看("n1")).toMatchObject({ ...空, 我发起的审核中: [{ id: "h", 审核人名: "名mgr", 驳回理由: null }] });
});

it("几位审核人用顿号连", async () => {
  await 单("h", { reviewerId: null });
  const 名 = (await 看("n1")).我发起的审核中[0].审核人名!;
  expect(名.split("、").sort()).toEqual(["名sys", "名sys2"]);
});

it("我被驳回的：带理由；超过作废天数的不返回", async () => {
  await 单("h", { status: "已驳回", doneAt: 天前(移交作废天数 - 1) });
  await 单("旧", { status: "已驳回", doneAt: 天前(移交作废天数 + 1) });
  await prisma.entNotice.create({ data: { userId: "n1", kind: "交接", title: "t", body: "客户仍在原负责人名下。理由：客户还在谈价", link: "/customers", dedupeKey: "handover:h:已驳回" } });
  expect(await 看("n1")).toMatchObject({ ...空, 我被驳回的: [{ id: "h", 审核人名: "名mgr", 驳回理由: "客户还在谈价", at: 天前(移交作废天数 - 1).toISOString() }] });
});

it("既是我审又是我发起：只进「等我审核」", async () => {
  await 单("h", { byUserId: "mgr" });
  expect(await 看("mgr")).toMatchObject({ ...空, 等我审核: [{ id: "h" }] });
});

it("客户名看不全的照现有打码写法", async () => {
  const 号 = ["139", "0000", "1234"].join("");
  await prisma.customer.update({ where: { id: "c" }, data: { name: `编的${号}` } });
  await prisma.customerPool.create({ data: { customerId: "c" } });
  await 单();
  const 名 = (await 看("mgr")).等我审核[0].客户名;
  expect(名).toContain("编的");
  expect(名).not.toContain(号);
});

it("查询条数不随单子条数涨", async () => {
  const 造 = async (i: number) => {
    await prisma.customer.create({ data: { id: `c${i}`, name: `名-c${i}`, phone: "", salesOwnerId: "n1" } });
    await prisma.project.create({ data: { id: `pj${i}`, name: `名-pj${i}`, customerId: `c${i}`, ownerId: "n1", creatorId: "n1" } });
    const 多 = { customerIds: JSON.stringify([`c${i}`]), lineConfirm: JSON.stringify([
      { 种: "客户", id: `c${i}`, 原负责人: "n1", 原线: "内贸", 新线: "外贸" },
      { 种: "项目", id: `pj${i}`, 原负责人: "n1", 原线: "内贸", 新线: "外贸" },
    ]) };
    await 单(`审${i}`, 多);
    await 单(`总${i}`, { ...多, reviewerId: null, fromUserId: "n2", byUserId: "n2" });
    await 单(`发${i}`, { ...多, byUserId: "mgr", fromUserId: "n2", reviewerId: "mgr2" });
    await 单(`驳${i}`, { ...多, byUserId: "mgr", status: "已驳回", doneAt: 天前(1) });
  };
  const 量 = async () => {
    await 看("mgr"); // 缓存先热
    记.开 = true; await 都等齐(记.们 as never, 记.句); 记.句 = [];
    try { const 果 = await 看("mgr"); await 都等齐(记.们 as never, 记.句); return { 数: 记.句.length, 果 }; } finally { 记.开 = false; }
  };
  await 造(0);
  const 一 = await 量();
  for (let i = 1; i < 6; i++) await 造(i);
  const 六 = await 量();
  expect([六.果.等我审核.length, 六.果.我发起的审核中.length, 六.果.我被驳回的.length]).toEqual([6, 6, 6]);
  expect(一.数).toBeGreaterThan(0);
  expect(六.数).toBe(一.数);
});

it("我被驳回的：发起人看不到的项目不带编号和名字；审核人那组照旧全列", async () => {
  await setSetting("enterprise.rule.org_scope", true); // 正式库是开着的；关着时人人看得到，藏不藏分不出
  invalidateSettingsCache();
  await prisma.customer.create({ data: { id: "d", name: "名-d", phone: "", salesOwnerId: "n2" } });
  await prisma.project.create({ data: { id: "pj-own", name: "编的自己项目", customerId: "c", ownerId: "n1", creatorId: "n1" } });
  await prisma.project.create({ data: { id: "pj-hide", name: "编的别人项目", customerId: "d", ownerId: "n2", creatorId: "n2" } });
  const 多 = { customerIds: JSON.stringify(["c", "d"]), lineConfirm: JSON.stringify([
    { 种: "项目", id: "pj-own", 原负责人: "n1", 原线: "内贸", 新线: "外贸" },
    { 种: "项目", id: "pj-hide", 原负责人: "n2", 原线: "内贸", 新线: "外贸" },
  ]) };
  await 单("驳", { ...多, status: "已驳回", doneAt: 天前(1) });
  const 我的 = (await 看("n1")).我被驳回的;
  expect(我的[0].线们.map((x) => x.id)).toEqual(["pj-own"]);
  expect(JSON.stringify(我的)).not.toContain("pj-hide");
  expect(JSON.stringify(我的)).not.toContain("编的别人项目");
  await 单("审", 多);
  expect((await 看("mgr")).等我审核[0].线们.map((x) => [x.id, x.名])).toEqual([["pj-own", "编的自己项目"], ["pj-hide", "编的别人项目"]]);
});
