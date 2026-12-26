/**
 * 公海分段计时接在公海页上（T-0747 第一步，lib/enterprise/pool-timing.ts）：
 * 开关开着，每打开一次公海、等计数到齐打一行；行里只有段名、毫秒、次数和 0 / 1，没有名字、搜索词、id；
 * 开关关着一行不打；开和关页面拿到的东西一样；计数晚到、计数失败都不改页面。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
  /** 有关键词时的「数」先过这道：测试拿它让数晚到、数失败 */
  数前: null as null | (() => Promise<void>),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/enterprise/pool-kw-count", async (原) => {
  const 真 = await 原<typeof import("@/lib/enterprise/pool-kw-count")>();
  return {
    ...真,
    现数分组: async (...a: Parameters<typeof 真.现数分组>) => { await mocks.数前?.(); return 真.现数分组(...a); },
    现数分组带隐: async (...a: Parameters<typeof 真.现数分组带隐>) => { await mocks.数前?.(); return 真.现数分组带隐(...a); },
  };
});

import type { ReactElement } from "react";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 无负责人占位Id } from "@/lib/no-owner-db";
import { 测试里开公海分组缓存 } from "@/lib/enterprise/pool-count-cache";
import { 公海页能搜到几位 } from "@/lib/enterprise/unified-pool-db";
import { 公海页主体 } from "@/app/(app)/pool/pool-body";
import type { 公海页地址 } from "@/app/(app)/pool/filters";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
type 页面 = Record<string, unknown> & { 计数?: Promise<Record<string, unknown> | null>; 行: { id: string }[] };
type 一行 = { 段: Record<string, [number, number]>; 命中: number; 未命中: number; 作废: number } & Record<string, unknown>;
const 前缀 = "[公海计时] ";
const 名头 = "编造机械";
let 管理员: 人, 销售: 人;
let 打过: string[] = [];

const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `编造${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: bizRole === "sales" ? "内贸" : null } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
/** 打开一次公海页，拿到递给界面的那些东西 */
const 打开 = async (u: 人, sp: 公海页地址 = {}): Promise<页面> => {
  mocks.user = { ...u };
  const e = await 以谁的身份(u.id, () => 公海页主体(u as never, { pageSize: "10", ...sp })) as ReactElement<页面>;
  return e.props;
};
const 到齐 = async (p: 页面) => { const 数 = await p.计数; await new Promise((r) => setImmediate(r)); return 数; };
const 计时行 = () => 打过.filter((x) => x.startsWith(前缀));
const 读 = (s: string) => JSON.parse(s.slice(前缀.length)) as 一行;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("CRM_POOL_CACHE_STATS", "1");
  管理员 = await 造人("dir", "ADMIN", "director");
  销售 = await 造人("ns", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  const 占位 = await 无负责人占位Id(prisma);
  for (let i = 0; i < 12; i++) {
    const c = await prisma.customer.create({ data: { name: `${名头}${i}号`, phone: `139${String(i).padStart(8, "0")}`, salesOwnerId: 占位 } });
    await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
  }
  invalidateSettingsCache();
  忘掉企业版范围();
  测试里开公海分组缓存(true);
  mocks.数前 = null;
  打过 = [];
  for (const k of ["log", "info", "warn", "error"] as const) vi.spyOn(console, k).mockImplementation((...a: unknown[]) => { 打过.push(a.map(String).join(" ")); });
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); 测试里开公海分组缓存(false); invalidateSettingsCache(); });

const 都有的段 = ["权限组织", "回收掉公海", "回收超时", "项目候选", "骨架", "分线", "属性名单", "回避名单", "历史隐藏", "取段", "拼页", "计数", "分配候选", "持有数", "渠道选项", "别线", "项目链接", "行总", "数总", "认领评级"];

describe("公海页分段计时", () => {
  it("开着：管理员、销售各打开一次，计数到齐后各恰好一行，段名齐，起止都是整数毫秒", async () => {
    for (const u of [管理员, 销售]) {
      打过 = [];
      const p = await 打开(u);
      expect(p.计数, "造的数要放得满一页，走先出行").toBeInstanceOf(Promise);
      await 到齐(p);
      expect(计时行(), u.name).toHaveLength(1);
      const r = 读(计时行()[0]);
      const 应 = u === 管理员 ? [...都有的段, "无效原因"] : 都有的段;
      expect(Object.keys(r.段).sort(), u.name).toEqual([...应].sort());
      for (const [起, 止] of Object.values(r.段)) {
        expect(Number.isInteger(起) && Number.isInteger(止)).toBe(true);
        expect(止).toBeGreaterThanOrEqual(起);
      }
      expect(r).toMatchObject({ 进程: process.pid, 先出: 1, 有词: 0, 有名单: 0, 能分配: u === 管理员 ? 1 : 0, 数失败: 0 });
      expect(r.命中 + r.未命中 + r.作废, "这次请求问过几次缓存").toBeGreaterThan(0);
    }
  });

  it("行里没有客户名、搜索词、人名、任何 id，只有约定的那几格", async () => {
    await 到齐(await 打开(管理员, { keyword: 名头 }));
    await 到齐(await 打开(销售, { keyword: 名头 }));
    expect(计时行()).toHaveLength(2);
    const ids = [...(await prisma.customer.findMany({ select: { id: true } })), ...(await prisma.user.findMany({ select: { id: true } }))].map((x) => x.id);
    for (const s of 计时行()) {
      for (const 字 of [名头, "编造", "SELECT", ...ids]) expect(s).not.toContain(字);
      const r = 读(s);
      expect(Object.keys(r).sort()).toEqual(["进程", "段", "命中", "未命中", "作废", "先出", "有词", "有名单", "能分配", "限线", "有回避", "数失败"].sort());
      for (const [k, v] of Object.entries(r)) if (k !== "段") expect(typeof v, k).toBe("number");
      expect(r.有词).toBe(1);
      expect(Object.keys(r.段)).toContain("项目名对上");
    }
  });

  it("关着：零行，页面拿到的和开着时逐字段一样", async () => {
    const 全 = async (u: 人, sp: 公海页地址) => { const p = await 打开(u, sp); const 数 = await 到齐(p); return JSON.stringify({ ...p, 计数: 数 }); };
    for (const u of [管理员, 销售]) for (const sp of [{}, { keyword: 名头 }, { page: "2" }, { createdFrom: "2000-01-01" }] as 公海页地址[]) {
      vi.stubEnv("CRM_POOL_CACHE_STATS", "1");
      打过 = [];
      const 开 = await 全(u, sp);
      expect(计时行()).toHaveLength(1);
      vi.stubEnv("CRM_POOL_CACHE_STATS", "");
      打过 = [];
      expect(await 全(u, sp)).toBe(开);
      expect(打过).toEqual([]);
    }
  });

  it("计数晚到：页面先返回，那一行等计数到齐才打，数总晚于行总", async () => {
    let 放!: () => void;
    const 门 = new Promise<void>((r) => { 放 = r; });
    mocks.数前 = () => 门;
    const p = await 打开(管理员, { keyword: 名头 });
    expect(p.行).toHaveLength(10);
    await new Promise((r) => setTimeout(r, 20));
    expect(计时行()).toHaveLength(0);
    放();
    await 到齐(p);
    expect(计时行()).toHaveLength(1);
    const { 段 } = 读(计时行()[0]);
    expect(段.数总[1]).toBeGreaterThan(段.行总[1]);
  });

  it("计数失败：页面照旧拿到 null（写「没取到」），仍打一行、数失败 1，不带错误原文", async () => {
    mocks.数前 = async () => { throw new Error(`坏了 ${名头}`); };
    const p = await 打开(管理员, { keyword: 名头 });
    expect(p.行).toHaveLength(10);
    expect(await 到齐(p)).toBeNull();
    expect(计时行()).toHaveLength(1);
    expect(读(计时行()[0]).数失败).toBe(1);
    expect(计时行()[0]).not.toContain("坏了");
  });

  it("两个人同时打开：两行，各是各的", async () => {
    const [甲, 乙] = await Promise.all([打开(管理员), 打开(销售)]);
    await Promise.all([到齐(甲), 到齐(乙)]);
    expect(计时行()).toHaveLength(2);
    expect(计时行().map((s) => 读(s).能分配).sort()).toEqual([0, 1]);
  });

  it("客户页搜不到时的「公海里有 N 位」不是打开公海，不打", async () => {
    mocks.user = { ...销售 };
    expect((await 以谁的身份(销售.id, () => 公海页能搜到几位(销售, 名头))).总数).toBe(12);
    expect(计时行()).toHaveLength(0);
  });
});
