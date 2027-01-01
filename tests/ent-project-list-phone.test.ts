/** T-1760 项目行的联系电话：打码同客户列表，客户看不到的不下发，看板卡片不带 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 参: [] as { query: string; params: string }[], 毫秒: 0, 们: new Set<{ $queryRawUnsafe: (sql: string) => Promise<unknown> }>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string; params: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) { 记.句.push(e.query); 记.参.push(e); } });
      记.们.add(this as never);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
/** 只有渲染整页那条才像在请求里（读得到 cookies） */
const 页 = vi.hoisted(() => ({ 开: false }));
vi.mock("next/headers", async (原) => ({ ...(await 原<object>()), cookies: async () => { if (!页.开) throw new Error("请求已结束"); return { get: () => undefined, getAll: () => [], has: () => false }; } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 是连接探测, 都等齐 } from "./query-log";
import { setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules-table";
import { 字段权限key } from "@/lib/biz-core/field-perm";
import CustomersPage from "@/app/(app)/customers/page";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表, 读看板一列, 看板卡片版 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";

type 人 = { id: string; name: string; role: string };
const 人们: Record<string, 人> = {};
const 号 = "13800001111";
const 公海号 = "13700002222";
const 别人号 = "13600003333";
const 公海客号 = "13500004444";

const 读 = async (谁: 人, sp: Record<string, string> = {}) => {
  mocks.user = { ...mocks.user, id: 谁.id, name: 谁.name, role: 谁.role };
  忘掉企业版范围();
  return 以谁的身份(谁.id, () => 读项目列表(谁, { pageSize: "100", ...sp }, 公海超时收回));
};
const 电话们 = async (谁: 人, sp: Record<string, string> = {}) => Object.fromEntries((await 读(谁, sp)).行.map((r) => [r.name, r.phone]));

const 建人 = async (名: string, role: string, bizRole: string, managerId?: string) => {
  const id = (await prisma.user.create({ data: { email: `${名}@t`, name: 名, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, ...(managerId ? { managerId } : {}) } });
  人们[名] = { id, name: 名, role };
};
const 建 = async (名: string, 客户主: string | null, 项目主: string, 联系人号: string | null) => {
  const c = await prisma.customer.create({
    data: { name: `客${名}`, phone: "", salesOwnerId: 人们[客户主 ?? 项目主].id, ...(客户主 ? {} : { pool: { create: {} } }), ...(联系人号 ? { contacts: { create: { name: "联", phone: 联系人号, isPrimary: true } } } : {}) },
  });
  await prisma.project.create({ data: { name: 名, customerId: c.id, ownerId: 人们[项目主].id, creatorId: 人们[项目主].id } });
};
beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true); // 不开 = 全员看得到全部客户，打码和看不看得到都测不出
  await 建人("销管", "SALES", "sales_mgr");
  await 建人("甲", "SALES", "sales", 人们.销管.id);
  await 建人("乙", "SALES", "sales");
  await 建人("教练", "SALES", "coach", 人们.销管.id);
  await 建("有号", "甲", "甲", 号);
  await 建("没号", "甲", "甲", null);
  await 建("公海客", null, "甲", 公海客号);
  // 项目在公海（客户还在甲名下）
  await 建("公海项", "甲", "甲", 公海号);
  await prisma.project.updateMany({ where: { name: "公海项" }, data: { pooledAt: new Date(0) } });
  await 建("别人客", "乙", "甲", 别人号);
});
afterAll(() => vi.unstubAllEnvs());

describe("项目行联系电话", () => {
  it("销售看自己的：取主联系人号、全出；没号 = null；看不到客户的不出", async () => {
    const t = await 电话们(人们.甲);
    expect(t.有号).toBe(号);
    expect(t.没号).toBeNull();
    expect(t.别人客 ?? null).toBeNull();
  });
  it("客户在公海：这一行在，页面数据里没有原号", async () => {
    const d = await 读(人们.甲);
    expect(d.行.map((r) => r.name)).toContain("公海客");
    expect(JSON.stringify(d.行)).not.toContain(公海客号);
  });
  it("主管看下属的：全出", async () => {
    expect((await 电话们(人们.销管)).有号).toBe(号);
  });
  it("教练：页面数据里没有原号码", async () => {
    const d = await 读(人们.教练);
    expect(d.行.length).toBeGreaterThan(0);
    expect(JSON.stringify(d.行)).not.toContain(号);
  });
  it("看板卡片不带电话", async () => {
    const d = await 读(人们.甲);
    expect("phone" in 看板卡片版(d.行[0])).toBe(false);
    const 列 = await 以谁的身份(人们.甲.id, () => 读看板一列(人们.甲, {}, "潜客培育", 0, 20));
    for (const r of 列?.行 ?? []) expect("phone" in r).toBe(false);
  });

  it("项目在公海（客户还在本人名下）：只出公海打码", async () => {
    const t = await 电话们(人们.销管, { pool: "1" }); // 公海里的项目只在公海页签列
    expect(t.公海项).toContain("*");
    expect(t.公海项).not.toBe(公海号);
  });

  it("能看项目、看不到客户的人：页面数据里没有那位的号码", async () => {
    const d = await 读(人们.甲);
    expect(d.行.map((r) => r.name)).toContain("别人客");
    expect(JSON.stringify(d.行)).not.toContain(别人号);
  });

  it("同一位客户，项目列表和客户列表显示一样", async () => {
    for (const 谁 of [人们.甲, 人们.销管, 人们.教练]) {
      const 项 = await 读(谁);
      忘掉企业版范围();
      页.开 = true;
      const el = await 以谁的身份(谁.id, () => (CustomersPage as (a: never) => Promise<unknown>)({ searchParams: Promise.resolve({}) } as never)).finally(() => { 页.开 = false; });
      const 客行 = (el as { props: { rows: { name: string; phone: string | null }[] } }).props.rows;
      let 比了 = 0;
      for (const 名 of ["有号", "没号"]) {
        const c = 客行.find((r) => r.name === `客${名}`);
        if (!c) continue;
        expect(项.行.find((r) => r.name === 名)?.phone || "", `${谁.name} ${名}`).toBe(c.phone || "");
        比了++;
      }
      expect(比了, 谁.name).toBe(2);
    }
  });

  it("字段权限把电话设成看不到的角色：打码，页面数据里没有原号", async () => {
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { sales: "藏" } });
    invalidateSettingsCache();
    try {
      const d = await 读(人们.甲);
      expect(d.行.find((r) => r.name === "有号")?.phone).toContain("*");
      expect(JSON.stringify(d.行)).not.toContain(号);
    } finally {
      await setSetting(规则.字段权限.key, false);
      invalidateSettingsCache();
    }
  });

  it("只开看板（不取列表页）、再看一列：不查电话", async () => {
    mocks.user = { ...mocks.user, id: 人们.甲.id, name: 人们.甲.name, role: 人们.甲.role };
    忘掉企业版范围();
    记.开 = true; await 都等齐(记.们, 记.句); 记.句 = [];
    const d = await 以谁的身份(人们.甲.id, () => 读项目列表(人们.甲, {}, 公海超时收回, undefined, { 每列: true, 要列表页: false }));
    const 列 = await 以谁的身份(人们.甲.id, () => 读看板一列(人们.甲, {}, "潜客培育", 0, 20));
    await 都等齐(记.们, 记.句); 记.开 = false;
    const 卡 = [...Object.values(d.每列 ?? {}).flat(), ...(列?.行 ?? [])];
    expect(卡.length).toBeGreaterThan(0);
    for (const r of 卡) expect("phone" in r).toBe(false);
    expect(记.句.filter((q) => /ContactMethod|`Customer`\.`phone`/.test(q))).toEqual([]);
  });

  it("看板卡片多于一页：联系人只查列表页那几位客户", async () => {
    await 建人("戊", "SALES", "sales");
    for (let i = 0; i < 15; i++) await 建(`戊项${i}`, "戊", "戊", `134000000${String(i).padStart(2, "0")}`);
    invalidateSettingsCache();
    mocks.user = { ...mocks.user, id: 人们.戊.id, name: "戊", role: "SALES" };
    忘掉企业版范围();
    记.开 = true; await 都等齐(记.们, 记.句); 记.句 = []; 记.参 = [];
    const d = await 以谁的身份(人们.戊.id, () => 读项目列表(人们.戊, { pageSize: "10", page: "2" }, 公海超时收回, undefined, { 每列: true, 要列表页: true }));
    await 都等齐(记.们, 记.句); 记.开 = false;
    const 页客户 = d.行.map((r) => r.customerId).sort();
    expect(页客户.length).toBe(5);
    expect(d.行.every((r) => !!r.phone)).toBe(true);
    const 全部 = (await prisma.customer.findMany({ where: { salesOwnerId: 人们.戊.id }, select: { id: true } })).map((c) => c.id);
    const 查过 = 记.参.filter((q) => /(FROM|JOIN) [^ ]*`Contact`/.test(q.query)).map((q) => q.params).join();
    expect(全部.filter((id) => 查过.includes(id)).sort()).toEqual(页客户);
  });

  it("查询条数和行数无关：2 行和 50 行一样多", async () => {
    const 量 = async (名: string, 条: number) => {
      await 建人(名, "SALES", "sales");
      for (let i = 0; i < 条; i++) await 建(`${名}项${i}`, 名, 名, `135${String(条).padStart(4, "0")}${String(i).padStart(4, "0")}`);
      invalidateSettingsCache();
      await 读(人们[名]);
      记.开 = true; await 都等齐(记.们, 记.句); 记.句 = [];
      const d = await 读(人们[名]);
      await 都等齐(记.们, 记.句); 记.开 = false;
      expect(d.行.length).toBe(条);
      expect(d.行.every((r) => !!r.phone)).toBe(true);
      return 记.句.length;
    };
    const 少 = await 量("丙", 2);
    const 多 = await 量("丁", 50);
    expect(少).toBeGreaterThan(0);
    expect(多).toBe(少);
  });
});
