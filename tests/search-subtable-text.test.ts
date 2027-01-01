/**
 * F-058 补全（1213A）：联系人号码子表里只有的微信 / 邮箱 / 旺旺，客户列表搜索框也要搜得到。
 * 12-02 已补子表微信（挂在联系人上的）；这里补：①子表邮箱、②客户本身的号（contactId 空，系统一直算「活的行」）的微信 / 邮箱 / 旺旺。
 * 范围不放宽：联系人删进回收站的不算；公海客户只认整串；别人的客户不露；电话「藏」着的人照搜邮箱、旺旺，不比微信（T-1421）。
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

let 老板: string, 销售: string, 销售乙: string, 藏号的: string;

const 名们 = async (谁: string, sp: 客户条件) =>
  以谁的身份(谁, async () => (await prisma.customer.findMany({ where: await 客户筛选条件(sp, 谁), select: { name: true }, orderBy: { name: "asc" } })).map((r) => r.name));

const 加行 = (customerId: string, contactId: string | null, kind: string, value: string) =>
  prisma.contactMethod.create({ data: { customerId, contactId, kind, value, numberKey: value.toLowerCase() } });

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
  销售 = await 建人("s1", "SALES", "sales");
  销售乙 = await 建人("s2", "SALES", "sales");
  藏号的 = await 建人("cs", "SALES", "coach");
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.字段权限.key, true);
  await setSetting(字段权限key, { 电话: { coach: "藏" } });
  invalidateSettingsCache();
  忘掉企业版范围();

  const 客 = (name: string, owner: string) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: owner, contacts: { create: { name: "主联系人", phone: "15000000001", isPrimary: true } } }, include: { contacts: true } });
  // 邮箱只在子表（挂在联系人上）
  const a = await 客("A子表邮箱", 销售);
  await 加行(a.id, a.contacts[0].id, "email", "Sub.Mail@Corp-Test.com");
  // 客户本身的号（contactId 空）：微信、旺旺、邮箱
  const b = await 客("B客户本身号", 销售);
  await 加行(b.id, null, "wechat", "WxOwn_Bee7");
  await 加行(b.id, null, "wangwang", "ww_bee_shop:kefu");
  await 加行(b.id, null, "email", "own.bee@corp-test.com");
  // 联系人删进回收站：他名下的子表行不算
  const c = await 客("C删了的联系人", 销售);
  const 删 = await prisma.contact.create({ data: { name: "离职的", customerId: c.id, deletedAt: new Date(0) } });
  await 加行(c.id, 删.id, "email", "gone.c@corp-test.com");
  await 加行(c.id, 删.id, "wechat", "wx_gone_c");
  // 别人的客户
  const e = await 客("E同事的", 销售乙);
  await 加行(e.id, e.contacts[0].id, "email", "colleague@corp-test.com");
  await 加行(e.id, null, "wechat", "wx_colleague_e");
  // 公海客户：只认整串
  const f = await 客("F公海", 销售);
  await 加行(f.id, f.contacts[0].id, "email", "pool.f@corp-test.com");
  await 加行(f.id, null, "wechat", "WxPool_Eff");
  await prisma.customerPool.create({ data: { customerId: f.id, reason: "手动" } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});
afterAll(() => prisma.$disconnect());

describe("子表里的邮箱 / 客户本身的号，搜索框搜得到", () => {
  it("邮箱只在子表：整串、片段、大小写不拘", async () => {
    for (const k of ["Sub.Mail@Corp-Test.com", "sub.mail@corp-test.com", "sub.mail"]) expect(await 名们(老板, { keyword: k }), k).toEqual(["A子表邮箱"]);
  });

  it("客户本身的微信 / 旺旺 / 邮箱（contactId 空）搜得到", async () => {
    for (const k of ["WxOwn_Bee7", "wxown_bee", "ww_bee_shop:kefu", "bee_shop", "own.bee@corp"]) expect(await 名们(老板, { keyword: k }), k).toEqual(["B客户本身号"]);
  });

  it("联系人删进回收站的子表行不算", async () => {
    expect(await 名们(老板, { keyword: "gone.c@corp-test.com" })).toEqual([]);
    expect(await 名们(老板, { keyword: "wx_gone_c" })).toEqual([]);
  });

  it("不放宽可见范围：销售甲搜不出同事的，老板搜得出（对照）", async () => {
    expect(await 名们(老板, { keyword: "wx_colleague_e" })).toEqual(["E同事的"]);
    expect(await 名们(老板, { keyword: "colleague@corp-test.com" })).toEqual(["E同事的"]);
    expect(await 名们(销售, { keyword: "wx_colleague_e" })).toEqual([]);
    expect(await 名们(销售, { keyword: "colleague@corp-test.com" })).toEqual([]);
    expect(await 名们(销售, { keyword: "WxOwn_Bee7" })).toEqual(["B客户本身号"]);
  });

  it("公海客户只认整串：片段不中（防试探），整串中（列表不摆公海，直接比关键词条件）", async () => {
    const 中 = async (k: string) => (await prisma.customer.findMany({ where: await 客户关键词条件(k, false, 老板), select: { name: true } })).map((r) => r.name);
    expect(await 中("WxPool_Eff")).toEqual(["F公海"]);
    expect(await 中("wxpool_eff")).toEqual(["F公海"]);
    expect(await 中("Pool_Ef")).toEqual([]);
    expect(await 中("pool.f@corp-test.com")).toEqual(["F公海"]);
    expect(await 中("pool.f@corp")).toEqual([]);
  });

  it("电话「藏」着的人照搜邮箱、旺旺，不比微信（T-1421）：先对照按名字搜得到", async () => {
    await prisma.customer.updateMany({ data: { salesOwnerId: 藏号的 } });
    expect(await 名们(藏号的, { keyword: "B客户本身号" })).toEqual(["B客户本身号"]);
    expect(await 名们(藏号的, { keyword: "WxOwn_Bee7" })).toEqual([]);
    expect(await 名们(藏号的, { keyword: "ww_bee_shop:kefu" })).toEqual(["B客户本身号"]);
    expect(await 名们(藏号的, { keyword: "sub.mail" })).toEqual(["A子表邮箱"]);
  });
});
