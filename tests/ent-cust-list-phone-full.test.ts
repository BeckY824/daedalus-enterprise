/**
 * 客户列表「联系电话」全显（29Q，11-20 客户管理员：展会大量现场加的客户要逐个加微信）：
 *   - 看得到这位客户、又不在公海的：列表行上是完整号码（浏览器那头带一键复制，见 ent-cust-list-phone-state.ui.test.ts）；
 *   - 公海里的客户照旧打码（用户 11-20 定「不显示」），WhatsApp 也是号码、一样打码；
 *   - 销售教练照旧打码（P-教练-05，规则开不开都打），字段权限里电话设成「看不到」的角色照旧打码；
 *   - 都在服务端打（query.ts 成列表行 + 号码脱敏器），浏览器拿不到原号。
 */
import { it, expect, beforeEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 字段权限key } from "@/lib/biz-core/field-perm";
import { 号码脱敏器 } from "@/lib/biz-core/phone-mask";
import { 客户行字段, 成列表行 } from "@/lib/enterprise/customer-list-query";
import { maskPhone } from "@/lib/utils";

const 手上的号 = "13912345678";
const 公海的号 = "15000000101";
const 座机 = "02166668888";
const 手上的WA = "+971 50 123 4567";
const 公海的WA = "+971 55 765 4321";
let 销售: string, 教练: string, 藏号的: string;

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
  销售 = await 建人("s1", "SALES", "sales");
  教练 = await 建人("coach", "SALES", "coach");
  藏号的 = await 建人("cs", "SALES", "sales_ops");
  // 企业版客户没有电话（E-260）：列表「联系电话」取主联系人的第一个号，Customer.phone 空串
  const 手上 = await prisma.customer.create({ data: { name: "手上的", phone: "", salesOwnerId: 销售, extra: { create: { whatsapp: 手上的WA } } } });
  // 先建的普通联系人号不同：取的是主联系人的号，不是先建的
  await prisma.contact.create({ data: { name: "助理", phone: "13700000000", customerId: 手上.id, createdAt: new Date("2026-01-01T00:00:00Z") } });
  await prisma.contact.create({ data: { name: "老板", phone: 手上的号, isPrimary: true, customerId: 手上.id } });
  // 主联系人主表电话格空、号在号码几行里：取第一个号码类（座机），邮箱不算
  const 座 = await prisma.customer.create({ data: { name: "座机的", phone: "", salesOwnerId: 销售 } });
  const 座联 = await prisma.contact.create({ data: { name: "前台", phone: null, isPrimary: true, customerId: 座.id } });
  await prisma.contactMethod.create({ data: { customerId: 座.id, contactId: 座联.id, kind: "email", value: "a@b.com", numberKey: "a@b.com", createdAt: new Date("2026-01-01T00:00:00Z") } });
  await prisma.contactMethod.create({ data: { customerId: 座.id, contactId: 座联.id, kind: "landline", value: 座机, numberKey: 座机 } });
  const 公海 = await prisma.customer.create({ data: { name: "公海的", phone: "", salesOwnerId: 销售, extra: { create: { whatsapp: 公海的WA } } } });
  await prisma.contact.create({ data: { name: "联系人", phone: 公海的号, isPrimary: true, customerId: 公海.id } });
  await prisma.customerPool.create({ data: { customerId: 公海.id } });
  // 只有邮箱的联系人、库里残留的客户电话：都不算号，还是空
  const 没号 = await prisma.customer.create({ data: { name: "没号的", phone: "13955550000", salesOwnerId: 销售 } });
  await prisma.contact.create({ data: { name: "只有邮箱", email: "x@y.com", isPrimary: true, customerId: 没号.id } });
  invalidateSettingsCache();
  忘掉企业版范围();
});

/** 用这个人的脱敏器出列表行，按客户名取电话 */
async function 号们(谁: string) {
  const 号 = await 号码脱敏器(谁);
  const rows = await prisma.customer.findMany({ select: 客户行字段 });
  return Object.fromEntries(rows.map((r) => [r.name, 成列表行(r, 号).phone]));
}

it("字段权限关着：销售看到完整号码（手机、座机）；公海里的照旧打码；没号的还是空", async () => {
  expect(await 号们(销售)).toEqual({ 手上的: 手上的号, 座机的: 座机, 公海的: maskPhone(公海的号), 没号的: "" });
});

it("销售教练：规则关着也一律打码（P-教练-05）；公海里的同样打码、不会被打两遍", async () => {
  expect(await 号们(教练)).toEqual({ 手上的: maskPhone(手上的号), 座机的: maskPhone(座机), 公海的: maskPhone(公海的号), 没号的: "" });
});

it("字段权限开着、电话设成「看不到」的角色照旧打码；没设的销售照旧完整", async () => {
  await setSetting(规则.字段权限.key, true);
  await setSetting(字段权限key, { 电话: { sales_ops: "藏" } });
  invalidateSettingsCache();
  忘掉企业版范围();
  expect(await 号们(藏号的)).toEqual({ 手上的: maskPhone(手上的号), 座机的: maskPhone(座机), 公海的: maskPhone(公海的号), 没号的: "" });
  expect((await 号们(销售)).手上的).toBe(手上的号);
});

it("WhatsApp 也是号码：手上的完整；公海里的打码（不给 wa.me 链接）；教练两个都打码", async () => {
  const WA们 = async (谁: string) => {
    const 号 = await 号码脱敏器(谁);
    const rows = await prisma.customer.findMany({ select: 客户行字段, where: { name: { in: ["手上的", "公海的"] } } });
    return Object.fromEntries(rows.map((r) => [r.name, 成列表行(r, 号).extra.whatsapp]));
  };
  expect(await WA们(销售)).toEqual({ 手上的: 手上的WA, 公海的: maskPhone(公海的WA) });
  expect(maskPhone(公海的WA)).toContain("*");
  expect(await WA们(教练)).toEqual({ 手上的: maskPhone(手上的WA), 公海的: maskPhone(公海的WA) });
});
