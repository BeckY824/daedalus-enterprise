/**
 * 座机搜索审查补用例（opus 审 a397ea24..136faa3e 的建议）：
 * 藏号不比号、不像号码按原文、公海整号正向、散联系人经限定层的可见、全局搜索联系人组带横线座机。
 * 不写日历日期：公海时间用 new Date(0)。
 * 先红后绿说明：这些用例对 136faa3e 本来就绿，是守卫（防以后改搜索时把这几条口径改丢）；
 * 守卫自检：把 散联系人号码条件 的不像号码分支删掉、或 联系人号码微信条件 去掉 比号 判断，对应用例转红。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "x", email: "x@local", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/app/(app)/contacts/ContactsView", () => ({ default: () => null }));
vi.mock("@/lib/search-keyword", async (orig) => {
  const m = await orig<typeof import("@/lib/search-keyword")>();
  return { ...m, 散联系人号码条件: vi.fn(m.散联系人号码条件) };
});

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 联系人号码微信条件, 散联系人号码条件 } from "@/lib/search-keyword";
import { 全局搜索 } from "@/app/(app)/global-search";
import ContactsPage from "@/app/(app)/contacts/page";
import type { Prisma } from "@/generated/prisma";

let 甲 = "", 乙 = "", 总管理 = "";

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  const 人 = async (key: string, bizRole: string) => {
    const u = await raw.user.create({ data: { email: `${key}@test`, name: key, title: "", role: "SALES", password: "x", active: true } });
    await raw.entMember.create({ data: { userId: u.id, bizRole, line: bizRole === "sales" ? "内贸" : null } });
    return u.id;
  };
  甲 = await 人("sa", "sales");
  乙 = await 人("sb", "sales");
  总管理 = await 人("dir", "director");
  const 占位 = await raw.user.create({ data: { email: 无负责人占位邮箱, name: "占位", title: "", role: "SALES", password: "x", active: false } });
  const 造 = async (id: string, phone: string, owner: string, 池 = false) => {
    await raw.customer.create({ data: { id, name: `客户${id}`, phone: "", salesOwnerId: owner, bizLine: "内贸" } });
    await raw.contact.create({ data: { id: `p${id}`, name: `联系${id}`, phone, customerId: id, isPrimary: true } });
    if (池) await raw.customerPool.create({ data: { customerId: id, reason: "手动", at: new Date(0) } });
  };
  await 造("a", "021-5550-0001", 甲);
  await 造("x", "021-5550-0003", 乙);
  await 造("h", "021-5550-0004", 占位.id, true);
  await 造("w", "abc-室", 甲);
  await raw.unassignedContact.create({ data: { id: "ua", name: "散甲", phone: "021-5550-0105", ownerId: 甲, fromCustomerName: "旧客户" } });
  await raw.unassignedContact.create({ data: { id: "ub", name: "散乙", phone: "021-5550-0106", ownerId: 乙, fromCustomerName: "旧客户" } });
  忘掉企业版范围();
}, 120_000);
afterAll(async () => { vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

const 以 = <T,>(id: string, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...mocks.user, id }; return 以谁的身份(id, fn); };
const 搜联系人 = (id: string, 词: string, 比号 = true) =>
  以(id, async () => {
    const where: Prisma.ContactWhereInput = { OR: [{ name: { contains: 词 } }, ...(await 联系人号码微信条件(词, 比号))] };
    return (await prisma.contact.findMany({ where })).map((c) => c.name).sort();
  });
const 搜散 = (id: string, 词: string) =>
  以(id, async () => (await prisma.unassignedContact.findMany({ where: { OR: await 散联系人号码条件(词) } })).map((c) => c.name).sort());
const 页行 = async (id: string, 词: string) =>
  (await 以(id, () => ContactsPage({ searchParams: Promise.resolve({ keyword: 词 }) }))) as unknown as { props: { rows: { name: string }[] } };

describe("不像号码的词按原文比", () => {
  it("散联系人号码条件(\"abc\") 就是 phone contains 原文", async () => {
    expect(await 散联系人号码条件("abc")).toEqual([{ phone: { contains: "abc" } }]);
  });
  it("带字母的词：联系人主电话按原文命中，不被当座机", async () => {
    expect(await 搜联系人(甲, "abc-室")).toContain("联系w");
    expect(await 搜联系人(甲, "abd-室")).not.toContain("联系w");
  });
});

describe("公海正向：看得到公海的角色整号命中", () => {
  it("总管理：带横线 / 纯数字整号命中公海联系人，片段不中", async () => {
    expect(await 搜联系人(总管理, "021-5550-0004")).toContain("联系h");
    expect(await 搜联系人(总管理, "02155500004")).toContain("联系h");
    expect(await 搜联系人(总管理, "5550-0004")).not.toContain("联系h");
  });
});

describe("散联系人经限定层：只看得到自己名下的", () => {
  it("销售乙搜不到甲的散联系人，甲自己搜得到；带横线、纯数字、片段都一样", async () => {
    for (const 词 of ["021-5550-0105", "02155500105", "5550-0105"]) {
      expect(await 搜散(乙, 词)).not.toContain("散甲");
      expect(await 搜散(甲, 词)).toContain("散甲");
    }
    expect(await 搜散(乙, "021-5550-0106")).toContain("散乙");
    expect(await 搜散(甲, "021-5550-0106")).not.toContain("散乙");
  });
  it("联系人页：销售乙按甲的散联系人座机搜，页面行里没有", async () => {
    expect((await 页行(乙, "021-5550-0105")).props.rows.map((r) => r.name)).not.toContain("散甲");
    expect((await 页行(甲, "021-5550-0105")).props.rows.map((r) => r.name)).toContain("散甲");
  });
});

describe("全局搜索联系人组：带横线座机", () => {
  const 全 = async (id: string, 词: string) => (await 以(id, () => 全局搜索(词))).联系人.map((c) => c.name);
  it("带横线 / 纯数字都中自己名下的，别人管辖的不中", async () => {
    for (const 词 of ["021-5550-0001", "02155500001"]) expect(await 全(甲, 词)).toContain("联系a");
    for (const 词 of ["021-5550-0003", "02155500003"]) expect(await 全(甲, 词)).not.toContain("联系x");
    expect(await 全(乙, "02155500003")).toContain("联系x");
  });
});

describe("电话藏着的人不按号码搜", () => {
  it("联系人号码微信条件(词, false) 不命中主电话", async () => {
    expect(await 搜联系人(甲, "021-5550-0001", false)).not.toContain("联系a");
    expect(await 搜联系人(甲, "02155500001", false)).not.toContain("联系a");
  });
  it("联系人页：销售电话设成藏，不调 散联系人号码条件，散联系人和联系人都搜不到", async () => {
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { sales: "藏" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    try {
      const spy = vi.mocked(散联系人号码条件);
      spy.mockClear();
      const r = await 页行(甲, "021-5550-0105");
      expect(spy).not.toHaveBeenCalled();
      expect(r.props.rows.map((x) => x.name)).not.toContain("散甲");
      expect((await 页行(甲, "021-5550-0001")).props.rows.map((x) => x.name)).not.toContain("联系a");
    } finally {
      await setSetting(字段权限key, {});
      invalidateSettingsCache();
      忘掉企业版范围();
    }
  });
});
