/**
 * 1215A-16 首页「3 天内回公海」卡点进客户列表（真 customers/page.tsx）：
 *   - 页面交给 CustomersView 的 filters 带着 recycleWithin（翻页、排序、每页条数、导出、跨页全选都用这份），只在值有效且客户回收开着时给
 *   - 行只含这一批；上次存的是看板视图也走列表；跨页全选（取全部客户ids）、导出条数只含这一批
 * 固定时钟只假 Date，期望值跟着输入的今天算，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null },
  看法: "" as string,
  在请求: false,
}));
vi.mock("next/headers", async (原) => ({
  ...(await 原<object>()),
  cookies: async () => {
    if (!mocks.在请求) throw new Error("不在请求里");
    return { get: (k: string) => (k === "customers-view" && mocks.看法 ? { name: k, value: mocks.看法 } : undefined) };
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/customers/CustomersView", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPending", () => ({ default: () => null }));
vi.mock("@/app/(app)/customers/HandoverPendingLazy", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import CustomersPage from "@/app/(app)/customers/page";
import { 取全部客户ids } from "@/app/(app)/customers/actions";
import { 加天, 三态扫过键 } from "@/lib/enterprise/tri-state";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { beijingDay } from "@/lib/business-clock";

const 固定毫秒 = 946_692_000_000;
let 今天: string;
let 乙: typeof mocks.user;

async function 开三态(开: boolean) {
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 加天(今天, -400) }, 三态: { ...默认三态规则, 开 } });
  invalidateSettingsCache();
  await setSetting(三态扫过键, `${"0".repeat(11)}${JSON.stringify((await 生效组织规则()).三态)}`);
  invalidateSettingsCache();
}
async function 页(sp: Record<string, string>) {
  mocks.user = { ...乙 };
  mocks.在请求 = true;
  try {
    const el = await 以谁的身份(乙.id, () => (CustomersPage as (a: never) => Promise<unknown>)({ searchParams: Promise.resolve(sp) } as never));
    return (el as { props: { rows: { id: string; name: string }[]; filters: Record<string, string>; total: number } }).props;
  } finally { mocks.在请求 = false; }
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(固定毫秒));
  今天 = beijingDay(new Date());
  mocks.看法 = "";
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  乙 = { id: u.id, name: "乙", email: "yi", role: "SALES", title: "", avatar: null };
  await setSetting(规则.按组织看客户.key, true);
  await 开三态(true);
  忘掉企业版范围();
  // 乙 12 位：5 位 2 天后进公海（在这一批里），7 位 10 天后
  for (let i = 0; i < 12; i++) {
    const c = await prisma.customer.create({ data: { name: `乙客户${String(i).padStart(2, "0")}`, phone: `1390000${3000 + i}`, salesOwnerId: 乙.id } });
    await prisma.entCustomerClock.create({ data: { customerId: c.id, state: "待回收", enteredDay: 加天(今天, -20), blocked: false, poolDueDay: 加天(今天, i < 5 ? 2 : 10) } });
  }
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("点卡进客户列表：3 天筛选跟着 filters 走", () => {
  it("行只含这一批；filters 带 recycleWithin（翻页、排序、导出、跨页全选都用它）", async () => {
    const p = await 页({ scope: "visible", recycleWithin: "3" });
    expect(p.rows.map((r) => r.name).sort()).toEqual(["乙客户00", "乙客户01", "乙客户02", "乙客户03", "乙客户04"]);
    expect(p.total).toBe(5);
    expect(p.filters.recycleWithin).toBe("3");
    // 翻页：一页 10 条（最小档）时只有 1 页；带着 filters 再查，翻到的还是这一批
    const 再 = await 页({ ...p.filters, pageSize: "10", page: "1" });
    expect(再.total).toBe(5);
    expect(再.filters.recycleWithin).toBe("3");
  });

  it("跨页全选 / 导出拿到的条件 = filters：只含这一批", async () => {
    const p = await 页({ scope: "visible", recycleWithin: "3" });
    mocks.user = { ...乙 };
    mocks.在请求 = true;
    try {
      const r = await 以谁的身份(乙.id, () => 取全部客户ids(p.filters as never));
      expect(r.ok && r.ids.length).toBe(5);
    } finally { mocks.在请求 = false; }
  });

  it("上次存的是看板视图：带 recycleWithin 照样是客户列表（行是客户，数 = 卡）", async () => {
    mocks.看法 = "board";
    const p = await 页({ scope: "visible", recycleWithin: "3" });
    expect(p.rows.length).toBe(5);
  });

  it("值不对（不是 3）或客户回收关着：不进 filters，当没筛", async () => {
    expect((await 页({ scope: "visible", recycleWithin: "5" })).filters.recycleWithin).toBeUndefined();
    await 开三态(false);
    忘掉企业版范围();
    const p = await 页({ scope: "visible", recycleWithin: "3" });
    expect(p.filters.recycleWithin).toBeUndefined();
  });

  it("这一批超过 10 位（共 13 位）：每页 10 条真翻到第 2 页，第 2 页 3 条、总数不变", async () => {
    for (let i = 0; i < 8; i++) {
      const c = await prisma.customer.create({ data: { name: `乙多${String(i).padStart(2, "0")}`, phone: `1390000${4000 + i}`, salesOwnerId: 乙.id } });
      await prisma.entCustomerClock.create({ data: { customerId: c.id, state: "待回收", enteredDay: 加天(今天, -20), blocked: false, poolDueDay: 加天(今天, 1) } });
    }
    忘掉企业版范围();
    const 一 = await 页({ scope: "visible", recycleWithin: "3", pageSize: "10", page: "1" });
    const 二 = await 页({ scope: "visible", recycleWithin: "3", pageSize: "10", page: "2" });
    expect(一.total).toBe(13);
    expect(二.total).toBe(13);
    expect(一.rows.length).toBe(10);
    expect(二.rows.length).toBe(3);
    expect(new Set([...一.rows, ...二.rows].map((r) => r.id)).size).toBe(13);
    expect(二.filters.recycleWithin).toBe("3");
  });

  it("带 recycleWithin 切到看板：新地址没有它、cookie = board（看板按项目，不认客户筛选）；CustomersView 切看板时确实传了它", async () => {
    const { 换客户页看法 } = await import("@/lib/customers-view-pref");
    const 去过: string[] = [];
    const 去 = { push: (u: string) => { 去过.push(u); }, refresh: () => { 去过.push("refresh"); } };
    vi.stubGlobal("document", { cookie: "" });
    vi.stubGlobal("location", { pathname: "/customers", search: "?scope=visible&recycleWithin=3&page=2" });
    try {
      换客户页看法("board", 去, ["recycleWithin"]);
      expect(去过).toEqual(["/customers?scope=visible"]);
      expect(document.cookie).toContain("customers-view=board");
    } finally { vi.unstubAllGlobals(); }
    const 源 = (await import("node:fs")).readFileSync("src/app/(app)/customers/CustomersView.tsx", "utf8");
    expect(源).toContain('换客户页看法(v === "看板" ? "board" : "list", router, v === "看板" ? ["recycleWithin", "namePending"] : [])');
  });
});
