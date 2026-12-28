/**
 * 公海客户的号码 / 微信搜索只认整号（整串）：片段搜不到（防试探打码号），整号搜得到；名下 / 不在公海的客户照旧片段包含。
 * 入口：客户关键词条件（FTS 路径 + GLOB 路径、onlyPicker 与否）、选客户弹窗、全局搜索、联系人页、手机号筛选、AI query_records 联系人、AI 找人（号码命中的id）。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "x", email: "x@local", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/app/(app)/contacts/ContactsView", () => ({ default: () => null }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 全局搜索 } from "@/app/(app)/global-search";
import { 搜客户 } from "@/app/(app)/customers/[id]/pick";
import ContactsPage from "@/app/(app)/contacts/page";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { 名字在别处, 找人详 } from "@/lib/agent/find-name";
import { 客户关键词SQL, 客户号码SQL, 设三字索引 } from "@/lib/search-keyword";

let 总管理 = "";
const 池 = { phone: "13866665678", landline: "01088886666", wx: "WxPool9981", name: "池客户丙" };
const 名下 = { phone: "13977771234", landline: "02166667777", wx: "WxOwn5566", name: "名下客户丁" };

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  const u = await raw.user.create({ data: { email: "dir@test", name: "dir", title: "", role: "SALES", password: "x", active: true } });
  await raw.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  总管理 = u.id;
  mocks.user = { ...mocks.user, id: u.id, name: "dir", role: "SALES" };
  const 占位 = await raw.user.create({ data: { email: 无负责人占位邮箱, name: "占位", title: "", role: "SALES", password: "x", active: false } });
  const 造 = async (id: string, o: typeof 池, owner: string) => {
    await raw.customer.create({ data: { id, name: o.name, phone: "", salesOwnerId: owner } });
    await raw.contact.create({ data: { id: `p${id}`, name: `联系${id}`, phone: o.phone, wechat: o.wx, customerId: id, isPrimary: true } });
    await raw.contactMethod.create({ data: { customerId: id, contactId: `p${id}`, kind: "landline", value: o.landline, numberKey: o.landline } });
  };
  await 造("cpool", 池, 占位.id);
  await raw.customerPool.create({ data: { customerId: "cpool", reason: "手动", at: new Date(Date.UTC(2026, 9, 1)) } });
  await 造("cown", 名下, u.id);
  // 库里存带格式的老写法（+86 / +1 / 空格横杠）、微信大小写混着的公海联系人：整号搜得到
  await raw.customer.create({ data: { id: "cfmt", name: "池客户戊", phone: "", salesOwnerId: 占位.id } });
  await raw.customerPool.create({ data: { customerId: "cfmt", reason: "手动", at: new Date(Date.UTC(2026, 9, 1)) } });
  await raw.contact.create({ data: { id: "pfmt1", name: "联系fmt1", phone: "+86 139-1234-9876", wechat: "WeChatAbCd77", customerId: "cfmt", isPrimary: true } });
  await raw.contact.create({ data: { id: "pfmt2", name: "联系fmt2", phone: "+1 650-555-0123", customerId: "cfmt" } });
  忘掉企业版范围();
}, 120_000);
afterAll(async () => {
  设三字索引(undefined);
  vi.unstubAllEnvs();
  忘掉企业版范围();
  await prisma.$disconnect();
});

const 词们 = {
  池手机片段: "66656", 池手机整号: 池.phone, 池手机带格式整号: "+86 138-6666-5678",
  池座机片段: "88886", 池座机整号: "010-88886666",
  池微信片段: "Pool99", 池微信整号: 池.wx, 池微信整号小写: 池.wx.toLowerCase(),
  名下手机片段: "77712", 名下座机片段: "66667", 名下微信片段: "Own55", 名下手机整号: 名下.phone,
};

/** 客户关键词SQL 命中的客户 id（四种组合：FTS / GLOB × 搜索框 / 选客户弹窗） */
async function 命中(词: string, 路径: "fts" | "glob", onlyPicker: boolean): Promise<string[]> {
  设三字索引(路径 === "fts");
  const w = await 以谁的身份(总管理, () => 客户关键词SQL(词, onlyPicker, 总管理));
  if (!w) return [];
  const rows = await raw.$queryRawUnsafe<{ id: string }[]>(`SELECT c.id FROM "Customer" c WHERE ${w.sql} ORDER BY c.id`, ...w.values);
  return rows.map((r) => r.id);
}
const 组合: ["fts" | "glob", boolean][] = [["fts", false], ["fts", true], ["glob", false], ["glob", true]];

describe("客户关键词SQL（搜索框 / 选客户弹窗，FTS 与 GLOB 两条路）", () => {
  for (const [路径, 弹窗] of 组合) {
    const 标 = `${路径} ${弹窗 ? "选客户弹窗" : "搜索框"}`;
    it(`${标}：公海客户手机、座机片段搜不到，整号搜得到；名下片段照旧`, async () => {
      for (const k of [词们.池手机片段, 词们.池座机片段]) expect(await 命中(k, 路径, 弹窗)).toEqual([]);
      for (const k of [词们.池手机整号, 词们.池手机带格式整号, 词们.池座机整号]) expect(await 命中(k, 路径, 弹窗)).toEqual(["cpool"]);
      for (const k of [词们.名下手机片段, 词们.名下座机片段]) expect(await 命中(k, 路径, 弹窗)).toEqual(["cown"]);
      expect(await 命中(词们.名下手机整号, 路径, 弹窗)).toEqual(["cown"]);
    });
  }
  for (const 路径 of ["fts", "glob"] as const) {
    it(`${路径} 搜索框：公海客户微信片段搜不到、整串（不分大小写）搜得到；名下片段照旧`, async () => {
      expect(await 命中(词们.池微信片段, 路径, false)).toEqual([]);
      expect(await 命中(词们.池微信整号, 路径, false)).toEqual(["cpool"]);
      expect(await 命中(词们.池微信整号小写, 路径, false)).toEqual(["cpool"]);
      expect(await 命中(词们.名下微信片段, 路径, false)).toEqual(["cown"]);
    });
  }
});

describe("手机号筛选（客户号码SQL）", () => {
  for (const 路径 of ["fts", "glob"] as const) {
    it(`${路径}：公海客户片段筛不到、整号筛得到；名下片段照旧`, async () => {
      设三字索引(路径 === "fts");
      const 筛 = async (k: string) => {
        const w = await 以谁的身份(总管理, () => 客户号码SQL(k, 总管理));
        const rows = await raw.$queryRawUnsafe<{ id: string }[]>(`SELECT c.id FROM "Customer" c WHERE ${w!.sql} ORDER BY c.id`, ...w!.values);
        return rows.map((r) => r.id);
      };
      expect(await 筛(词们.池手机片段)).toEqual([]);
      expect(await 筛(词们.池手机整号)).toEqual(["cpool"]);
      expect(await 筛(词们.名下手机片段)).toEqual(["cown"]);
    });
  }
});

describe("选客户弹窗、全局搜索、联系人页", () => {
  const 搜 = async (k: string) => JSON.stringify(await 以谁的身份(总管理, () => 搜客户(k)));
  const 全 = async (k: string) => JSON.stringify(await 以谁的身份(总管理, () => 全局搜索(k)));
  const 页 = async (k: string) => JSON.stringify(((await 以谁的身份(总管理, () => ContactsPage({ searchParams: Promise.resolve({ keyword: k }) }))) as unknown as { props: { rows: unknown } }).props.rows);
  it("选客户弹窗（搜客户）", async () => {
    设三字索引(undefined);
    expect(await 搜(词们.池手机片段)).not.toContain(池.name);
    expect(await 搜(词们.池座机片段)).not.toContain(池.name);
    expect(await 搜(词们.池手机整号)).toContain(池.name);
    expect(await 搜(词们.池座机整号)).toContain(池.name);
    expect(await 搜(词们.名下手机片段)).toContain(名下.name);
  });
  it("全局搜索：联系人组、客户组", async () => {
    设三字索引(undefined);
    for (const k of [词们.池手机片段, 词们.池座机片段, 词们.池微信片段]) expect(await 全(k)).not.toContain(池.name);
    for (const k of [词们.池手机片段, 词们.池微信片段]) expect(await 全(k)).not.toContain("联系cpool");
    for (const k of [词们.池手机整号, 词们.池座机整号, 词们.池微信整号]) expect(await 全(k)).toContain(池.name);
    expect(await 全(词们.池手机整号)).toContain("联系cpool");
    expect(await 全(词们.池微信整号)).toContain("联系cpool");
    expect(await 全(词们.名下手机片段)).toContain(名下.name);
    expect(await 全(词们.名下微信片段)).toContain("联系cown");
    // 联系人组比子表号码（1.1）：名下座机片段中，公海座机只认整号
    expect(await 全(词们.名下座机片段)).toContain("联系cown");
    expect(await 全(词们.池座机片段)).not.toContain("联系cpool");
    expect(await 全(词们.池座机整号)).toContain("联系cpool");
  });
  it("联系人页 / 全局搜索联系人组：库里存 +86 / +1 写法整号搜得到、微信大小写不同整号搜得到", async () => {
    for (const f of [页, 全]) {
      expect(await f("13912349876")).toContain("联系fmt1");
      expect(await f("+1 650-555-0123")).toContain("联系fmt2");
      expect(await f("wechatabcd77")).toContain("联系fmt1");
      expect(await f("2349876")).not.toContain("联系fmt1");
      expect(await f("echatabcd")).not.toContain("联系fmt1");
    }
  });
  it("联系人页搜索框", async () => {
    for (const k of [词们.池手机片段, 词们.池微信片段]) expect(await 页(k)).not.toContain("联系cpool");
    expect(await 页(词们.池手机整号)).toContain("联系cpool");
    expect(await 页(词们.池微信整号)).toContain("联系cpool");
    expect(await 页(词们.名下手机片段)).toContain("联系cown");
    expect(await 页(词们.名下微信片段)).toContain("联系cown");
    expect(await 页(词们.名下座机片段)).toContain("联系cown");
    expect(await 页(词们.池座机片段)).not.toContain("联系cpool");
    expect(await 页(词们.池座机整号)).toContain("联系cpool");
  });
});

describe("AI：query_records 联系人表、找人按号码", () => {
  const ctx = (): ToolContext => ({ userId: 总管理, userName: "dir", b: { customer: "客户", brief: "", statusLabels: {}, 术语: {} } as never, recordOffset: 0, proposals: [] });
  const 查 = async (字段: string, 值: string) => JSON.stringify((await 以谁的身份(总管理, () => TOOL_MAP.get("query_records")!.run({ 表: "联系人", 条件: [{ 字段, 运算: "包含", 值 }] }, ctx()))).data);
  it("query_records 联系人：电话 / 微信包含", async () => {
    expect(await 查("电话", 词们.池手机片段)).not.toContain("联系cpool");
    expect(await 查("电话", 词们.池手机整号)).toContain("联系cpool");
    expect(await 查("微信", 词们.池微信片段)).not.toContain("联系cpool");
    expect(await 查("微信", 词们.池微信整号)).toContain("联系cpool");
    expect(await 查("电话", 词们.名下手机片段)).toContain("联系cown");
    expect(await 查("微信", 词们.名下微信片段)).toContain("联系cown");
  });
  it("query_records 联系人：库里存 +86 / +1 写法整号搜得到、微信大小写不同整号搜得到，片段搜不到", async () => {
    expect(await 查("电话", "13912349876")).toContain("联系fmt1");
    expect(await 查("电话", "+1 650 555 0123")).toContain("联系fmt2");
    expect(await 查("电话", "6505550123")).not.toContain("联系fmt2");
    expect(await 查("电话", "1234987")).not.toContain("联系fmt1");
    expect(await 查("微信", "wechatabcd77")).toContain("联系fmt1");
    expect(await 查("微信", "WECHATABCD")).not.toContain("联系fmt1");
  });
  it("找人按号码（名字在别处）：手机、座机", async () => {
    const 找 = async (p: string) => JSON.stringify(await 以谁的身份(总管理, () => 名字在别处(p, (x) => x, { 号码: p, 我: 总管理 })));
    for (const p of ["66656", "88886"]) expect(await 找(p)).not.toContain("联系cpool");
    for (const p of [池.phone, 池.landline]) expect(await 找(p)).toContain("联系cpool");
    expect(await 找("77712")).toContain("联系cown");
    expect(await 找("66667")).toContain("联系cown");
  });
  it("找人详按座机：客户组中（座机只在子表）；公海片段客户组、联系人组都不中", async () => {
    const 表们 = async (p: string) => (await 以谁的身份(总管理, () => 找人详(p, (x) => x, (v) => v, 总管理))).命中.map((h) => h.表);
    expect(await 表们(词们.池座机整号)).toContain("客户");
    expect(await 表们(词们.名下座机片段)).toContain("客户");
    const 片 = JSON.stringify(await 以谁的身份(总管理, () => 找人详(词们.池座机片段, (x) => x, (v) => v, 总管理)));
    expect(片).not.toContain(池.name);
    expect(片).not.toContain("联系cpool");
  });
});

describe("AI：query_records 联系人表按电话也比号码子表（P2-L1f）", () => {
  const ctx = (id: string): ToolContext => ({ userId: id, userName: "x", b: { customer: "客户", brief: "", statusLabels: {}, 术语: {} } as never, recordOffset: 0, proposals: [] });
  const 查 = async (id: string, 值: string) => JSON.stringify((await 以谁的身份(id, () => TOOL_MAP.get("query_records")!.run({ 表: "联系人", 条件: [{ 字段: "电话", 运算: "包含", 值 }] }, ctx(id)))).data);
  it("名下客户：子表座机片段命中", async () => {
    expect(await 查(总管理, 词们.名下座机片段)).toContain("联系cown");
  });
  it("公海客户：子表座机片段不命中、整号命中", async () => {
    expect(await 查(总管理, 词们.池座机片段)).not.toContain("联系cpool");
    expect(await 查(总管理, 词们.池座机整号)).toContain("联系cpool");
  });
  it("电话藏着的角色：不比号码，返回隐藏说明、不带行", async () => {
    const u = await raw.user.create({ data: { email: "hide@test", name: "hide", title: "", role: "SALES", password: "x", active: true } });
    await raw.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { sales: "藏" } });
    invalidateSettingsCache();
    忘掉企业版范围();
    const r = await 查(u.id, 词们.名下座机片段);
    expect(r).toContain("电话、微信是隐藏的");
    expect(r).not.toContain("联系cown");
  });
});
