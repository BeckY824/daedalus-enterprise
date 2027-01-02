/**
 * 按号码搜索：联系方式子表（手机、WhatsApp、座机）里带横杠、空格、括号存的号，输纯数字、带空格、带横杠都搜得到（E-637 同批）。
 * 只改搜索不动数据：库里原样存着；电话「藏」的角色照旧搜不到。座机进搜索范围见 customers-phone-created-filter.test.ts
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 字段权限key } from "@/lib/biz-core/field-perm";
import { 客户筛选条件, type 客户条件 } from "@/lib/enterprise/customer-list-query";
import { 客户关键词条件 } from "@/lib/biz-core/search-keyword";

let 老板: string, 藏号的: string;

const 名们 = async (谁: string, sp: 客户条件) =>
  以谁的身份(谁, async () => (await prisma.customer.findMany({ where: await 客户筛选条件(sp, 谁), select: { name: true }, orderBy: { name: "asc" } })).map((r) => r.name));
const 弹窗 = async (谁: string, k: string) =>
  以谁的身份(谁, async () => (await prisma.customer.findMany({ where: await 客户关键词条件(k, true, 谁), select: { name: true } })).map((r) => r.name));

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 建人 = async (email: string, role: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  老板 = await 建人("boss", "ADMIN", "director");
  藏号的 = await 建人("cs", "SALES", "sales_ops");
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.字段权限.key, true);
  await setSetting(字段权限key, { 电话: { sales_ops: "藏" } });
  invalidateSettingsCache();
  忘掉企业版范围();

  const 客 = async (name: string, 号们: [string, string][]) => {
    const c = await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 藏号的, contacts: { create: { name: `${name}联系人`, phone: null, isPrimary: true } } }, include: { contacts: true } });
    for (const [kind, value] of 号们) await prisma.contactMethod.create({ data: { customerId: c.id, contactId: c.contacts[0].id, kind, value, numberKey: value.replace(/\D/g, "") } });
  };
  // 子表里带格式存的老号：横杠、空格、括号、全角横杠
  await 客("甲座机", [["landline", "021-8888 9999"]]);
  await 客("乙手机", [["phone", "136-4444-5555"]]);
  await 客("丙WA", [["whatsapp", "+86 135 6666 7777"]]);
  await 客("丁括号", [["landline", "(0571) 7777-6666"]]);
  await 客("戊全角", [["phone", "137－2222－3333"]]);
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});
afterAll(() => prisma.$disconnect());

describe("子表带格式存的号按数字搜", () => {
  it("纯数字、带空格、带横杠的输入都搜得到（库里原样不动）", async () => {
    const 期望: [string[], string][] = [
      [["02188889999", "021 8888 9999", "021-8888-9999", "88889999", "8888 9999"], "甲座机"],
      [["13644445555", "136 4444 5555", "136-4444-5555", "44445555"], "乙手机"],
      [["13566667777", "135 6666 7777", "+86 135 6666 7777", "66667777"], "丙WA"],
      [["057177776666", "0571 7777 6666", "0571-7777-6666", "77776666"], "丁括号"],
      [["13722223333", "137-2222-3333", "22223333"], "戊全角"],
    ];
    for (const [们, 名] of 期望) for (const k of 们) {
      expect(await 名们(老板, { keyword: k }), `列表 ${k}`).toEqual([名]);
      expect(await 弹窗(老板, k), `弹窗 ${k}`).toEqual([名]);
    }
    expect((await prisma.contactMethod.findFirstOrThrow({ where: { kind: "landline", customerId: (await prisma.customer.findFirstOrThrow({ where: { name: "甲座机" } })).id } })).value).toBe("021-8888 9999");
  });

  it("没有的号搜不到；电话「藏」着的角色纯数字、带格式都搜不到", async () => {
    expect(await 名们(老板, { keyword: "02177778888" })).toEqual([]);
    for (const k of ["02188889999", "021-8888-9999", "13644445555", "136 4444 5555"]) {
      expect(await 名们(藏号的, { keyword: k }), k).toEqual([]);
      expect(await 弹窗(藏号的, k), k).toEqual([]);
    }
  });
});
