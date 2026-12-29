/**
 * T-1421 二：微信栏对电话藏着的人打码，搜索和 X³ 筛选也不能拿微信号（整串或一段）反查。名字、邮箱照搜。数据全是编的。
 */
import { beforeAll, afterAll, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`REDIRECT:${u}`); }, notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 客户关键词条件, 联系人号码微信条件, 号码藏着 } from "@/lib/search-keyword";
import { 按线找客户 } from "@/lib/enterprise/pool-line-search";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 全局搜索 } from "@/app/(app)/global-search";
import ContactsPage from "@/app/(app)/contacts/page";
import { TOOL_MAP } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 教练: 人, 兼: 人, 主管: 人;

const 造人 = async (key: string, bizRole: string): Promise<人> => {
  const email = `${key}@x`;
  const u = await raw.user.create({ data: { email, name: key, title: "", role: "SALES", password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, line: "内贸" } });
  return { id: u.id, name: key, email, role: "SALES", title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); return 以谁的身份(u.id, fn); };

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  await prisma.setting.create({ data: { key: 公海按线开关key, value: "true" } });
  销售 = await 造人("sales_a", "sales");
  教练 = await 造人("coach", "coach");
  兼 = await 造人("both", "sales,coach");
  主管 = await 造人("sup", "director");
  const 占位 = await raw.user.create({ data: { email: 无负责人占位邮箱, name: "占位", title: "", role: "SALES", password: "x", active: false } });
  const 造 = async (id: string, name: string, owner: string, bizLine: string, c: { name: string; wechat: string; email?: string }, 池 = false) => {
    await raw.customer.create({ data: { id, name, phone: "", salesOwnerId: owner, bizLine } });
    await raw.contact.create({ data: { id: `p${id}`, customerId: id, isPrimary: true, ...c } });
    if (池) await raw.customerPool.create({ data: { customerId: id, reason: "手动", at: new Date(0) } });
  };
  const 子表 = (id: string, value: string) => raw.contactMethod.create({ data: { customerId: id, contactId: `p${id}`, kind: "wechat", value, numberKey: value } });
  await 造("a", "样本客户甲", 销售.id, "内贸", { name: "样本联系甲", wechat: "sample_wx01zq", email: "sample_a@example.com" });
  await 子表("a", "second_wx02kv");
  await raw.customerExtra.create({ data: { customerId: "a", wechat: "extra_wx03jy" } });
  await 造("n", "样本客户乙", 销售.id, "内贸", { name: "samename_04", wechat: "samename_04" });
  await 造("h", "样本公海丙", 占位.id, "内贸", { name: "样本联系丙", wechat: "pool_wx05", email: "sample_h@example.com" }, true);
  await 子表("h", "pool_wx06");
  await raw.customerExtra.create({ data: { customerId: "h", wechat: "pool_wx07" } });
  await 造("w", "样本公海丁", 占位.id, "外贸", { name: "样本联系丁", wechat: "line_wx08" }, true);
  await raw.unassignedContact.create({ data: { id: "u1", name: "样本散人", wechat: "free_wx09", fromCustomerName: "样本旧客户" } });
  忘掉企业版范围();
}, 120_000);
afterAll(async () => { vi.unstubAllEnvs(); 忘掉企业版范围(); await prisma.$disconnect(); });

const 客户 = (u: 人, 词: string, 选客户 = false) => 以(u, async () =>
  (await raw.customer.findMany({ where: await 客户关键词条件(词, 选客户, u.id) })).map((c) => c.id).sort());
const 联系人 = (u: 人, 词: string) => 以(u, async () =>
  (await raw.contact.findMany({ where: { OR: [{ name: { contains: 词 } }, ...(await 联系人号码微信条件(词, !(await 号码藏着(u.id))))] } })).map((c) => c.id).sort());

// 老格、子表、外贸档案各一个；zq / kv / jy 是 2 个字的词，走不建索引的那条路
const 微信词: [string, string][] = [["sample_wx01zq", "a"], ["wx01", "a"], ["zq", "a"], ["second_wx02kv", "a"], ["wx02", "a"], ["kv", "a"], ["extra_wx03jy", "a"], ["wx03", "a"], ["jy", "a"]];
const 公海整串: [string, string][] = [["pool_wx05", "h"], ["pool_wx06", "h"], ["pool_wx07", "h"]];

describe("电话藏着的人不按微信搜", () => {
  it("纯教练、兼教练：客户搜索搜不到（整串和一段都是）", async () => {
    for (const u of [教练, 兼]) for (const [词] of [...微信词, ...公海整串]) expect([词, await 客户(u, 词)]).toEqual([词, []]);
  });
  it("销售、主管：照旧（一段搜得到，公海只认整串）", async () => {
    for (const u of [销售, 主管]) {
      for (const [词, id] of [...微信词, ...公海整串]) expect([词, await 客户(u, 词)]).toEqual([词, [id]]);
      expect(await 客户(u, "wx05")).toEqual([]);
    }
  });
  it("客户名、邮箱照搜；微信和联系人名一样时按名字搜得到", async () => {
    expect(await 客户(教练, "样本客户甲")).toEqual(["a"]);
    expect(await 客户(教练, "sample_a@example")).toEqual(["a"]);
    expect(await 客户(教练, "sample_h@example.com")).toEqual(["h"]);
    expect(await 客户(教练, "samename_04")).toEqual(["n"]);
    expect(await 联系人(教练, "samename_04")).toEqual(["pn"]);
  });
  it("联系人搜索：教练搜不到老格和子表微信，销售照旧", async () => {
    for (const 词 of ["sample_wx01zq", "wx01", "second_wx02kv", "pool_wx05", "pool_wx06"]) expect([词, await 联系人(教练, 词)]).toEqual([词, []]);
    expect(await 联系人(销售, "wx02")).toEqual(["pa"]);
    expect(await 联系人(销售, "pool_wx06")).toEqual(["ph"]);
  });
  it("全局搜索", async () => {
    const r = await 以(教练, () => 全局搜索("wx01"));
    expect([r.客户, r.联系人]).toEqual([[], []]);
    expect((await 以(销售, () => 全局搜索("wx01"))).联系人.length).toBe(1);
  });
  it("联系人页：没挂客户的联系人按微信搜不到，按名字搜得到", async () => {
    const 页 = async (u: 人, keyword: string) => JSON.stringify(await 以(u, () => ContactsPage({ searchParams: Promise.resolve({ keyword }) })));
    expect(await 页(教练, "free_wx09")).not.toContain("样本散人");
    expect(await 页(教练, "样本散人")).toContain("样本旧客户");
  });
  it("别线公海认人：兼教练搜整串认不出，按名字认得出；销售照旧", async () => {
    const 别线 = (u: 人, 词: string) => 以(u, async () => (await 按线找客户(u.id, 词))?.别线({}, 10));
    expect(await 别线(兼, "line_wx08")).toEqual([]);
    expect(await 别线(兼, "样本公海丁")).toEqual(["w"]);
    expect(await 别线(销售, "line_wx08")).toEqual(["w"]);
  });
  it("X³ 按微信筛：教练被拦，销售照旧", async () => {
    const 查 = (u: 人) => 以(u, () => TOOL_MAP.get("query_records")!.run({ 表: "联系人", 条件: [{ 字段: "微信", 运算: "包含", 值: "wx01" }] }, { userId: u.id, b: DEFAULT_BUSINESS } as never));
    for (const u of [教练, 兼]) expect(JSON.stringify(await 查(u))).toContain("不能按电话、微信筛选");
    const r = JSON.stringify(await 查(销售));
    expect(r).not.toContain("不能按电话、微信筛选");
    expect(r).toContain("样本联系甲");
  });
});
