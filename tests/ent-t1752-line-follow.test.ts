/**
 * T-1752 两处跟上：批量预看超 100 先拦、一次取齐；冷项目催办找上级先认项目的业务线。数据全是编的，时间全由固定常量推出。
 */
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 当前 = vi.hoisted(() => ({ 我: { id: "sys", name: "sys", role: "SALES" } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));

const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) 记.句.push(e.query); });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});

import { prisma } from "@/lib/prisma";
import { 都等齐, 是连接探测 } from "./query-log";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 批量转让项目 } from "@/app/(app)/projects/bulk-transfer-actions";
import { 跨线预看 } from "@/app/(app)/customers/cross-line-preview";
import { 冷项目分档, 冷项目行文字, 选择结果文字 } from "@/lib/enterprise/cold-project-remind";
import { 读冷项目列表 } from "@/lib/enterprise/cold-choice-list";
import { 冷项目三选一开关, 记三选一 } from "@/lib/enterprise/cold-choice";
import { 注入开关读取 } from "@/lib/capability";
import { 读组织 } from "@/lib/enterprise/org";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { beijingDay } from "@/lib/business-clock";

const 天 = 86_400_000;
const 基 = 1_760_000_000_000;
const 过 = (n: number) => new Date(基 + n * 天);
const 人们: [string, string, "内贸" | "外贸" | null, string | null, boolean][] = [
  ["sys", "director", null, null, true],
  ["总内", "director", "内贸", null, true],
  ["总外", "director", "外贸", null, true],
  ["mgr", "sales_mgr", null, null, true],
  ["n1", "sales", "内贸", "mgr", true], ["w1", "sales", "外贸", "mgr", true],
  ["孤", "sales", "内贸", null, true],
  ["走", "sales", "内贸", null, false],
  ["n2", "sales", "内贸", "总内", true],
  ["无", "sales", null, null, true],
];

let 还原: (() => void) | null = null;
beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await prisma.user.createMany({ data: 人们.map(([id, , , , active]) => ({ id, name: id, email: `${id}@x`, password: "x", role: "SALES", active })) });
  await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, line, managerId]) => ({ userId, bizRole, line, managerId })) });
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-1)) }, 三态: { ...默认三态规则, 开: true } });
  invalidateSettingsCache();
}, 60_000);
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); 还原?.(); 还原 = null; });

const 身份 = <T,>(我: string, fn: () => Promise<T>) => {
  当前.我 = { id: 我, name: 我, role: "SALES" };
  忘掉企业版范围();
  return 以谁的身份(我, fn);
};
const 客 = (id: string, ownerId: string, bizLine: string | null) => prisma.customer.create({ data: { id, name: `名-${id}`, phone: "", salesOwnerId: ownerId, bizLine, createdAt: 过(-1) } });
const 项 = (id: string, customerId: string, ownerId: string, bizLine: string | null) => prisma.project.create({ data: { id, name: id, customerId, ownerId, creatorId: ownerId, bizLine, phase: "商机", node: "痛点挖掘", createdAt: 过(0) } });

/* ── 批量预看 ── */
const 批 = async (n: number) => {
  const ids = Array.from({ length: n }, (_, i) => `p${i}`);
  await prisma.customer.createMany({ data: ids.map((id) => ({ id: `c-${id}`, name: `名-${id}`, phone: "", salesOwnerId: "n1", bizLine: "内贸" })) });
  await prisma.project.createMany({ data: ids.map((id) => ({ id, name: id, customerId: `c-${id}`, ownerId: "n1", creatorId: "n1", bizLine: "内贸", phase: "商机", node: "痛点挖掘" })) });
  return ids;
};

it("批量预看超过 100 个：先拦，话和批量转让同一句", async () => {
  const ids = await 批(101);
  const 看 = await 身份("mgr", () => 跨线预看("w1", { 项目: ids, 批量: true }));
  const 真 = await 身份("mgr", () => 批量转让项目(ids, "w1", Object.fromEntries(ids.map((id) => [id, "n1"]))));
  expect(真).toMatchObject({ ok: false, error: "一次最多转让 100 个，请分批操作（这次选了 101 个）" });
  expect(看).toEqual({ 位们: [], 能发起: false, 拒: (真 as { error: string }).error });
});

it("批量预看 3 个和 100 个：查库条数一样多，每个项目只带自己的确认", async () => {
  const ids = await 批(100);
  const 数 = async (n: number) => {
    记.句 = []; 记.开 = true; await 都等齐(记.们, 记.句); 记.句 = [];
    try {
      const 看 = await 身份("mgr", () => 跨线预看("w1", { 项目: ids.slice(0, n), 批量: true }));
      await 都等齐(记.们, 记.句);
      expect(看.位们).toHaveLength(n);
      expect(看.位们.every((x) => x.需确认 && x.对象.length === 1 && x.对象[0].种 === "项目" && x.客户id === `c-${x.对象[0].id}`)).toBe(true);
    } finally { 记.开 = false; }
    return 记.句.length;
  };
  await 数(3); // 先跑一遍，把只读一次的配置读掉
  const 三 = await 数(3);
  expect(三).toBeGreaterThan(0);
  expect(await 数(100)).toBe(三);
}, 60_000);

/* ── 催办找上级 ── */
const 开 = () => { 还原?.(); 还原 = 注入开关读取((k) => ((k as string) === 冷项目三选一开关 ? true : undefined)); };
const 分档 = async (第 = 120) => 冷项目分档(await 读组织(), { ...默认组织规则, 三态: { ...默认三态规则, 开: true } }, 过(第), 1);
const 钉 = async (...客户们: string[]) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(过(120));
  for (const customerId of 客户们) await prisma.entCustomerClock.create({ data: { customerId, state: "活跃", enteredDay: beijingDay(过(-1)) } });
};
const 简 = (xs: { 客户名: string; 数: number; 序: string }[] | undefined) => (xs ?? []).map((x) => [x.客户名, x.数, x.序]);

const 全 = (出: Awaited<ReturnType<typeof 分档>>, u: string) => [...(出.get(u)?.上级 ?? []), ...(出.get(u)?.总管 ?? []), ...(出.get(u)?.代收 ?? [])];
/** 开关开着、第 119 天（42 + 7×11：上级和总管理同一天到坎） */
const 到档 = async (...客户们: string[]) => { 开(); await 钉(...客户们); vi.setSystemTime(过(119)); return 分档(119); };
/** 收件人在冷项目列表里看得到这一行，客户名一致 */
const 看得到 = async (u: string, 行们: { 序: string; 客户名: string }[], 第 = 119) => {
  const 列 = await 身份(u, () => 读冷项目列表({ id: u, role: "SALES" }, 过(第)));
  expect(行们.length).toBeGreaterThan(0);
  for (const x of 行们) expect(列.find((y) => y.id === x.序)?.客户).toBe(x.客户名);
};

it("格 1：项目外贸、没有直属上级：发给看得到的内贸总管理，外贸总管理不收", async () => {
  await 客("c", "孤", "内贸"); await 项("p", "c", "孤", "外贸");
  const 出 = await 到档("c");
  expect(简(全(出, "总内"))).toEqual([["名-c", 1, "p"]]);
  expect(全(出, "总外")).toEqual([]);
  await 看得到("总内", 全(出, "总内"));
});

it("格 2：有直属上级、第 42 天起：上级照收，总管理发看得到的那位", async () => {
  await 客("c", "n1", "内贸"); await 项("p", "c", "n1", "外贸");
  const 出 = await 到档("c");
  expect(简(全(出, "mgr"))).toEqual([["名-c", 1, "p"]]);
  expect(简(全(出, "总内"))).toEqual([["名-c", 1, "p"]]);
  expect(全(出, "总外")).toEqual([]);
  await 看得到("mgr", 全(出, "mgr"));
  await 看得到("总内", 全(出, "总内"));
});

it("格 3：继续跟已用完：发看得到的总管理", async () => {
  await 客("c", "n1", "内贸"); await 项("p", "c", "n1", "外贸"); 开();
  await prisma.entProjectCold.create({ data: { projectId: "p", coldDay: beijingDay(过(0)), deferCount: 3, deferNext: 119 } });
  await 钉("c"); vi.setSystemTime(过(119));
  const 出 = await 分档(119);
  const 用满 = (u: string) => 出.get(u)?.用满 ?? [];
  expect(简(用满("总内"))).toEqual([["名-c", 1, "p"]]);
  expect(用满("总外")).toEqual([]);
  await 看得到("总内", 用满("总内"));
});

it("格 4：客户外贸、负责人内贸：同一规矩", async () => {
  await 客("c", "孤", "外贸"); await 项("p", "c", "孤", null);
  const 出 = await 到档("c");
  expect(简(全(出, "总内"))).toEqual([["名-c", 1, "p"]]);
  expect(全(出, "总外")).toEqual([]);
  await 看得到("总内", 全(出, "总内"));
});

it("格 5：负责人停用、两条线：代收各归各线", async () => {
  await 客("c", "走", "内贸"); await 项("p1", "c", "走", "内贸"); await 项("p2", "c", "走", "外贸");
  const 出 = await 到档("c");
  expect(简(全(出, "总内"))).toEqual([["名-c", 1, "p1"]]);
  expect(简(全(出, "总外"))).toEqual([["名-c", 1, "p2"]]);
  await 看得到("总内", 全(出, "总内"));
  await 看得到("总外", 全(出, "总外"));
});

it("格 6：两条线总管理都看得到：按项目的线各收各的", async () => {
  await prisma.entMember.update({ where: { userId: "孤" }, data: { dottedManagerId: "总外" } });
  await 客("c", "孤", "内贸"); await 项("p1", "c", "孤", "内贸"); await 项("p2", "c", "孤", "外贸");
  const 出 = await 到档("c");
  expect(简(全(出, "总内"))).toEqual([["名-c", 1, "p1"]]);
  expect(简(全(出, "总外"))).toEqual([["名-c", 1, "p2"]]);
  await 看得到("总内", 全(出, "总内"));
  await 看得到("总外", 全(出, "总外"));
});

it("项目线「暂不分配」：按客户的业务线发", async () => {
  await prisma.entMember.update({ where: { userId: "孤" }, data: { dottedManagerId: "总外" } });
  await 客("c", "孤", "外贸"); await 项("p", "c", "孤", "暂不分配");
  const 出 = await 到档("c");
  expect(简(全(出, "总外"))).toEqual([["名-c", 1, "p"]]);
  expect(全(出, "总内")).toEqual([]);
  await 看得到("总外", 全(出, "总外"));
});

it("格 7：项目和客户都没标线的和标外贸的合一行：按负责人的线算，写「内贸、外贸共有」", async () => {
  await 客("c", "n1", null); await 项("p1", "c", "n1", null); await 项("p2", "c", "n1", "外贸");
  const 行 = 全(await 到档("c"), "mgr");
  expect(简(行)).toEqual([["名-c", 2, "p1"]]);
  expect(冷项目行文字(行[0], "上级", (x) => x, undefined)).toContain("「名-c」内贸、外贸共有 2 个冷项目");
  await 看得到("mgr", 行);
});

it("格 8：三选一关着时第 120 / 210 天：收件人和改动前一样（只认客户线）", async () => {
  await 客("c", "孤", "内贸"); await 项("p", "c", "孤", "外贸"); await 钉("c");
  const 一 = await 分档(120);
  expect(简(一.get("总内")?.上级)).toEqual([["名-c", 1, "p"]]);
  expect(一.get("总外")).toBeUndefined();
  vi.setSystemTime(过(210));
  const 二 = await 分档(210);
  expect(简(二.get("总内")?.总管)).toEqual([["名-c", 1, "p"]]);
  expect(二.get("总外")).toBeUndefined();
  // 开关关着时冷项目页是空的：收件人能不能看到，算完行再打开开关核
  开();
  await 看得到("总内", 一.get("总内")!.上级, 120);
  await 看得到("总内", 二.get("总内")!.总管, 210);
});

it("负责人没业务线、没上级，项目外贸：系统管理员收到催办", async () => {
  await 客("c", "无", null); await 项("p", "c", "无", "外贸");
  const 出 = await 到档("c");
  expect(简(全(出, "sys"))).toEqual([["名-c", 1, "p"]]);
  expect(全(出, "总内")).toEqual([]);
  expect(全(出, "总外")).toEqual([]);
  await 看得到("sys", 全(出, "sys"));
});

it("只有一条线：行和原来一样，不带线", async () => {
  await 客("c", "n1", "内贸"); await 项("p1", "c", "n1", "内贸"); await 项("p2", "c", "n1", null);
  const 行 = 全(await 到档("c"), "mgr");
  expect(简(行)).toEqual([["名-c", 2, "p1"]]);
  expect(行[0].两线).toBeUndefined();
  expect(冷项目行文字(行[0], "上级", (x) => x, undefined)).toContain("「名-c」有 2 个冷项目");
});

it("直属上级同时是一条线的总管理：同一客户仍只收一行", async () => {
  await 客("c", "n2", "内贸"); await 项("p1", "c", "n2", "内贸"); await 项("p2", "c", "n2", "外贸");
  const 出 = await 到档("c");
  expect(简(全(出, "总内"))).toEqual([["名-c", 2, "p1"]]);
  expect(全(出, "总内")[0].两线).toBe(true);
  expect(全(出, "总外")).toEqual([]); // 外贸总管理看不到内贸负责人的项目
});

it("待选清单里停用负责人那一行：认项目的线，空着才认客户的线", async () => {
  还原 = 注入开关读取((k) => ((k as string) === 冷项目三选一开关 ? true : undefined));
  await 客("c", "走", "内贸"); await 项("p1", "c", "走", "外贸"); await 项("p2", "c", "走", null); await 钉("c");
  const 列 = async (u: string) => (await 身份(u, () => 读冷项目列表({ id: u, role: "SALES" }, 过(120)))).filter((x) => x.已停用).map((x) => x.id);
  expect(await 列("总外")).toEqual(["p1"]);
  expect(await 列("总内")).toEqual(["p2"]);
});

const 选过 = async (负责人: string, ...项目: string[]) => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(过(119));
  for (const id of 项目) await 身份(负责人, () => 记三选一({ id: 负责人, name: 负责人, role: "SALES" } as never, id, "继续跟"));
  await prisma.auditLog.updateMany({ data: { at: 过(119) } }); // at 是库里默认值，不跟假时钟
  vi.setSystemTime(过(120));
  return 分档();
};
const 结 = (出: Awaited<ReturnType<typeof 分档>>, u: string) => (出.get(u)?.结果 ?? []).map((x) => [x.数, x.序]);

it("次日选择结果、没有直属上级：外贸总管理看不到这个项目，给内贸总管理", async () => {
  还原 = 注入开关读取((k) => ((k as string) === 冷项目三选一开关 ? true : undefined));
  await 客("c", "孤", "内贸"); await 项("p1", "c", "孤", "外贸"); await 项("p2", "c", "孤", null);
  const 出 = await 选过("孤", "p1", "p2");
  expect(结(出, "总内")).toEqual([[2, "p1"]]);
  expect(结(出, "总外")).toEqual([]);
});

it("次日选择结果、有直属上级：上级只收一行，行里两条线都看得出", async () => {
  还原 = 注入开关读取((k) => ((k as string) === 冷项目三选一开关 ? true : undefined));
  await 客("c", "n1", "内贸"); await 项("p1", "c", "n1", "外贸"); await 项("p2", "c", "n1", "内贸");
  const 出 = await 选过("n1", "p1", "p2");
  expect(结(出, "mgr")).toEqual([[2, "p1"]]);
  expect(选择结果文字(出.get("mgr")!.结果![0], (x) => x)).toContain("（内贸、外贸共 2 个）");
});
