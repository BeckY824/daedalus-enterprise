/**
 * 联系人页顶部搜索按号键比主电话（B1-4 实操：存「021-5550-0001」，搜 021-5550-0001 / 02155500001 落空）。
 * 带横线、带空格的座机，手机号照旧；销售搜别人名下的座机搜不到；公海只认整号。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "x", email: "x@local", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 联系人号码微信条件, 散联系人号码条件 } from "@/lib/search-keyword";
import type { Prisma } from "@/generated/prisma";

let 甲 = "", 乙 = "";

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  const 人 = async (key: string) => {
    const u = await raw.user.create({ data: { email: `${key}@test`, name: key, title: "", role: "SALES", password: "x", active: true } });
    await raw.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
    return u.id;
  };
  甲 = await 人("sa");
  乙 = await 人("sb");
  const 占位 = await raw.user.create({ data: { email: 无负责人占位邮箱, name: "占位", title: "", role: "SALES", password: "x", active: false } });
  const 造 = async (id: string, phone: string, owner: string, 池 = false) => {
    await raw.customer.create({ data: { id, name: `客户${id}`, phone: "", salesOwnerId: owner, bizLine: "内贸" } });
    await raw.contact.create({ data: { id: `p${id}`, name: `联系${id}`, phone, customerId: id, isPrimary: true } });
    if (池) await raw.customerPool.create({ data: { customerId: id, reason: "手动", at: new Date(0) } });
  };
  await 造("a", "021-5550-0001", 甲);
  await 造("b", "021 5550 0002", 甲);
  await 造("m", "13800001111", 甲);
  await 造("x", "021-5550-0003", 乙);
  await 造("h", "021-5550-0004", 占位.id, true);
  await raw.unassignedContact.create({ data: { id: "u1", name: "散人", phone: "021-5550-0005", fromCustomerName: "旧客户" } });
  忘掉企业版范围();
}, 120_000);
afterAll(async () => { vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

const 搜 = (id: string, 词: string) =>
  以谁的身份(id, async () => {
    mocks.user = { ...mocks.user, id };
    const where: Prisma.ContactWhereInput = { OR: [{ name: { contains: 词 } }, ...(await 联系人号码微信条件(词, true))] };
    return (await prisma.contact.findMany({ where })).map((c) => c.name).sort();
  });

describe("联系人页按号键搜主电话", () => {
  it("带横线存的座机：带横线、纯数字、只输一段都搜得到", async () => {
    for (const 词 of ["021-5550-0001", "02155500001", "5550-0001", "55500001"]) expect(await 搜(甲, 词)).toContain("联系a");
  });
  it("带空格存的座机：照样搜得到", async () => {
    expect(await 搜(甲, "021 5550 0002")).toContain("联系b");
    expect(await 搜(甲, "02155500002")).toContain("联系b");
  });
  it("手机号照旧", async () => {
    expect(await 搜(甲, "13800001111")).toContain("联系m");
    expect(await 搜(甲, "138-0000-1111")).toContain("联系m");
  });
  it("不越权：销售甲搜不到销售乙名下的座机，公海只认整号", async () => {
    expect(await 搜(甲, "021-5550-0003")).not.toContain("联系x");
    expect(await 搜(甲, "02155500003")).not.toContain("联系x");
    expect(await 搜(乙, "02155500003")).toContain("联系x");
    expect(await 搜(甲, "5550-0004")).not.toContain("联系h");
  });
  it("未归属联系人的电话也按号键比", async () => {
    const 条件 = await 散联系人号码条件("021-5550-0005");
    expect((await raw.unassignedContact.findMany({ where: { OR: 条件 } })).map((c) => c.name)).toEqual(["散人"]);
    expect(await raw.unassignedContact.count({ where: { OR: await 散联系人号码条件("55500005") } })).toBe(1);
    expect(await raw.unassignedContact.count({ where: { OR: await 散联系人号码条件("55500099") } })).toBe(0);
  });
});
