/**
 * T-0805 旧页面带着手机号筛选、电话字段中途被藏掉：看板「再看」、详情上一条 / 下一条不接没筛过的行，提示刷新；
 * 刷新后（页面自己知道不能按号码筛）不再带这个条件，照常往后取。X³ 知道页面有手机号筛选、但拿不到号码。
 * 名字、号码全是编造的；时间是固定输入。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "甲", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 再看一列 } from "@/app/(app)/customers/board-actions";
import { 再看项目页一列 } from "@/app/(app)/projects/board-actions";
import { 客户列表取页 } from "@/app/(app)/customers/[id]/adjacent";
import { 客户页看板首屏条件 } from "@/app/(app)/customers/board-query";
import { 看板查询串 } from "@/lib/board-more-keep";
import { 认页面 } from "@/lib/enterprise/ai-context-page";

const 段 = "1390000";
const 固定 = Date.UTC(2020, 0, 1);
const 筛中 = new Set<string>();
const 作为 = <T,>(fn: () => Promise<T>) => { 忘掉企业版范围(); return 以谁的身份(mocks.user.id, fn); };
const 设电话 = async (藏: boolean) => {
  await setSetting(字段权限key, 藏 ? { 电话: { sales: "藏" } } : {});
  invalidateSettingsCache();
  忘掉企业版范围();
};

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  mocks.user.id = (await prisma.user.create({ data: { email: "a@x", name: "甲", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: mocks.user.id, bizRole: "sales" } });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.字段权限.key, true);
  // 前 22 位的号码对得上筛选，后 8 位对不上；对不上的改得更晚，没筛时排在前面
  for (let i = 0; i < 30; i++) {
    const 中 = i < 22;
    const c = await prisma.customer.create({ data: { name: `示例${i}`, phone: "", salesOwnerId: mocks.user.id, contacts: { create: { name: "联系人", phone: `${中 ? 段 : "1371111"}${String(i).padStart(4, "0")}`, isPrimary: true } } } });
    const p = await prisma.project.create({ data: { name: `项目${i}`, customerId: c.id, ownerId: mocks.user.id, creatorId: mocks.user.id, phase: "线索", node: "潜客培育", updatedAt: new Date(固定 + i * 60_000) } });
    if (中) 筛中.add(p.id);
  }
});
beforeEach(() => 设电话(false));
afterAll(async () => { vi.unstubAllEnvs(); invalidateSettingsCache(); await prisma.$disconnect(); });

describe.each([["项目页看板", 再看项目页一列], ["客户页看板", 再看一列]] as const)("%s「再看」", (_名, 再看) => {
  const 取 = (地址: string) => 作为(() => 再看(地址, "潜客培育", 20));
  it("没藏：只接对得上号码的", async () => {
    const r = await 取(`?phone=${段}`);
    if (!r.ok) throw new Error(r.error);
    expect(r.总).toBe(22);
    expect(r.行).toHaveLength(2);
    expect(r.行.every((x) => 筛中.has(x.id))).toBe(true);
  });
  it("筛着时电话被藏掉：整个拒绝、提示刷新，一行都不给", async () => {
    await 设电话(true);
    const r = await 取(`?phone=${段}`);
    expect(r).toEqual({ ok: false, error: "筛选条件变了，请刷新" });
  });
  it("藏着、没带手机号（或只有空格）：照常往后取", async () => {
    await 设电话(true);
    for (const 地址 of ["", "?phone=", "?phone=%20"]) expect(await 取(地址)).toMatchObject({ ok: true, 总: 30 });
  });
  it("刷新后地址上还留着手机号：页面不再带它，「再看」不会一直被拒", async () => {
    await 设电话(true);
    expect(await 取(看板查询串(`?phone=${段}`, false))).toMatchObject({ ok: true, 总: 30 });
  });
});

it("首屏：电话藏着时地址上留着的手机号和「联系电话」先去掉，只负责项目的人那份条件和「再看」一致；没藏时原样", async () => {
  const 首屏 = (sp: { phone?: string; xf?: string }) => 作为(() => 客户页看板首屏条件(sp, mocks.user.id));
  await 设电话(false);
  expect((await 首屏({ phone: 段 })).仅项目客户).toBeNull();
  await 设电话(true);
  const 没筛 = (await 首屏({})).仅项目客户;
  expect(没筛).not.toBeNull();
  expect((await 首屏({ phone: 段 })).仅项目客户).toEqual(没筛);
  expect((await 首屏({ xf: "hasphone:1" })).仅项目客户).toEqual(没筛);
});

it("客户页看板：更多筛选里的「联系电话 有 / 无」同样拒绝", async () => {
  await 设电话(true);
  expect(await 作为(() => 再看一列("?xf=hasphone%3A1", "潜客培育", 20))).toEqual({ ok: false, error: "筛选条件变了，请刷新" });
});

it("详情上一条 / 下一条：列表带手机号、电话被藏掉后不给，不跳到没筛过的客户", async () => {
  expect((await 作为(async () => (await 客户列表取页({ phone: 段 }))!(1))).ids).toHaveLength(20);
  await 设电话(true);
  expect(await 作为(() => 客户列表取页({ phone: 段 }))).toBeNull();
  expect(await 作为(() => 客户列表取页({}))).not.toBeNull();
});

describe("看板查询串", () => {
  it("能按号码筛：原样；不能：只去掉手机号和「联系电话」，别的条件不动", () => {
    const 原 = `?keyword=abc&phone=${段}&xf=hasphone%3A1%3Bhasemail%3A1`;
    expect(看板查询串(原, true)).toBe(原);
    expect(看板查询串("?keyword=abc", false)).toBe("?keyword=abc");
    const q = new URLSearchParams(看板查询串(原, false));
    expect([...q]).toEqual([["keyword", "abc"], ["xf", "hasemail:1"]]);
    expect(看板查询串("?xf=hasphone%3A0", false)).toBe("");
  });
});

describe("X³ 当前页", () => {
  it.each(["/customers", "/projects"])("%s 筛了手机号：告诉 X³ 有这个筛选、要它明说没按这个筛；号码不出现在任何一处", (路) => {
    const r = 认页面(路, new URLSearchParams(`phone=${段}`), null, ["示例甲"])!;
    expect(r.标签).toContain("筛了手机号");
    expect(r.提示).toContain("没有按你页面上的手机号筛选");
    expect(r.提示.indexOf("没有按你页面上的手机号筛选")).toBeLessThan(300); // 接口只收前 1200 字，说明要在名单前面
    expect(JSON.stringify(r)).not.toContain(段);
  });
  it("没筛手机号（或只有空格）：不提", () => {
    for (const q of ["", "phone=", "phone=%20"]) expect(JSON.stringify(认页面("/customers", new URLSearchParams(q)))).not.toContain("手机号");
  });
});
