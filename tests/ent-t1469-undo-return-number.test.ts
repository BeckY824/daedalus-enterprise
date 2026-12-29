/** 合并客户后两个号在三处查重都认得到；撤回时号还给原来那位（T-1469 第 6 轮审查并入） */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "乙", email: "yi", role: "SALES", title: "", avatar: null } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 登录.user }));

import { 查号码 } from "@/app/(app)/customers/number-actions";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 执行导入 } from "@/app/(app)/customers/import-actions";
import { 猜列, 字段表 } from "@/lib/import/fields";
import { getBusiness } from "@/lib/business";
import { detachContact } from "@/app/(app)/customers/[id]/actions";
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 合并预览, 执行合并, 撤回合并, 合成联系人, type 同一个人 } from "@/lib/enterprise/customer-merge";

/** 每用一次走 1 分钟：先后有别 */
let 钟 = 2_000_000_000_000;
const 走钟 = () => new Date((钟 += 60_000));
type 人 = { id: string; name: string; role: string };
let 乙: 人;
let 序 = 0;

type 格值 = { whatsapp?: string; wechat?: string; email?: string; alibabaId?: string };
const 甲号: 格值 = { whatsapp: "+8613900000001", wechat: "wx_test_a", email: "a@example.com", alibabaId: "ali_test_a" };
const 乙号: 格值 = { whatsapp: "+8613900000002", wechat: "wx_test_b", email: "b@example.com", alibabaId: "ali_test_b" };

async function 客户(extra: 格值, 有联系人 = true) {
  序++;
  const c = await raw.customer.create({
    data: {
      name: `编造公司${序}`, phone: "", salesOwnerId: 乙.id, extra: { create: extra },
      ...(有联系人 ? { contacts: { create: { name: `联系人${序}`, phone: `1390000${String(1000 + 序)}`, isPrimary: true } } } : {}),
    },
    include: { contacts: true },
  });
  return { id: c.id, 人: c.contacts[0]?.id ?? "", 名: c.contacts[0]?.name ?? "" };
}
async function 并(a: string, b: string, 同一个人?: 同一个人[]) {
  const r = await 执行合并(prisma, a, b, 乙, { 现在: 走钟(), 同一个人 });
  if (!r.ok) throw new Error(r.error);
  return r.mergeId;
}
const 撤 = async (id: string) => {
  const r = await 撤回合并(prisma, id, 乙, 走钟());
  if (!r.ok) throw new Error(r.error);
  return r.没还原;
};
const 档 = async (id: string) => {
  const x = await raw.customerExtra.findUnique({ where: { customerId: id } });
  return { whatsapp: x?.whatsapp ?? null, wechat: x?.wechat ?? null, email: x?.email ?? null, alibabaId: x?.alibabaId ?? null };
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await raw.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } });
  乙 = { id: u.id, name: u.name, role: "SALES" };
  登录.user.id = u.id;
  await raw.entMember.create({ data: { userId: 乙.id, bizRole: "sales" } });
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

const 合人 = async (a: string, b: string) => { const r = await 合成联系人(prisma, a, b, 乙, 走钟()); if (!r.ok) throw new Error(r.error); return r.mergeId; };
const X = "13911110009";
const 人 = (客: string, name: string, phone: string) => raw.contact.create({ data: { customerId: 客, name, phone } });
const 电 = async (id: string) => (await raw.contact.findUniqueOrThrow({ where: { id } })).phone!;

/** 导入只有总管理能用：换总管理导，导完换回来 */
const 总管导 = async (名: string, 号: string) => {
  const u = await raw.user.upsert({ where: { email: "zong" }, update: {}, create: { email: "zong", name: "总管", title: "", role: "SALES", password: "x" } });
  await raw.entMember.upsert({ where: { userId: u.id }, update: {}, create: { userId: u.id, bizRole: "director" } });
  const 原 = 登录.user;
  登录.user = { ...原, id: u.id, name: "总管", email: "zong" };
  忘掉企业版范围();
  const 表头 = ["姓名", "手机号"];
  try { return await 执行导入({ 表头, 数据: [[名, 号]], 映射: 猜列(表头, 字段表(await getBusiness())), 重复行: "跳过" }, "t.xlsx"); } finally { 登录.user = 原; 忘掉企业版范围(); }
};

describe("合并后两个号，三处入口都认得到；撤回后各回各家", () => {
  const 三处 = async (号: string, 家: string) => {
    const 前 = await raw.customer.count();
    const 查 = await 查号码("手机号", 号);
    expect(查, "首页查重").toMatchObject({ ok: true, 撞: { id: 家 } });
    const 建 = await saveCustomer({ name: `编造新客${号}`, phone: "", followStatus: "待跟进", decisionStatus: "了解中", salesOwnerId: 乙.id, 企业号码: { 类型: "手机号", 值: 号 }, 企业资料: { bizLine: "内贸" } } as never);
    expect(建.ok, "建档").toBe(false);
    expect(JSON.stringify(建), "建档撞的是哪家").toContain(`「${(await raw.customer.findUniqueOrThrow({ where: { id: 家 } })).name}」`);
    const 导 = await 总管导(`编造导入${号}`, 号);
    if (!导.ok) throw new Error(`导入没跑 ${导.error}`);
    expect(导.新建, "导入").toBe(0);
    expect(await raw.customer.count()).toBe(前);
  };
  it.each([["不合成", false], ["合成一位", true]])("%s", async (_, 合) => {
    const a = await 客户(甲号), b = await 客户(乙号);
    const 甲电 = await 电(a.人), 乙电 = await 电(b.人);
    const m = await 并(a.id, b.id, 合 ? [{ 留: a.人, 并: b.人 }] : undefined);
    for (const 号 of [甲电, 乙电, "13900000002"]) await 三处(号, a.id);
    await 撤(m);
    await 三处(甲电, a.id);
    await 三处(乙电, b.id);
  });
  it("对照：没人用过的号，导入建得成", async () => {
    const 导 = await 总管导("编造导入", "13955556666");
    expect(导).toMatchObject({ ok: true, 新建: 1 });
  });
});

describe("撤回时号还给原来那位", () => {
  it.each([["合成前就有", false], ["合成后才录", true]])("别家同号：%s", async (_, 后) => {
    const a = await 客户({}, false), c = await 客户({}, false);
    const p = await 人(a.id, "留", "13911110001"), q = await 人(a.id, "并", X);
    if (!后) await 人(c.id, "三", X);
    const m = await 合人(p.id, q.id);
    if (后) await 人(c.id, "三", X);
    const 没 = await 撤(m);
    expect(没, "都还回去了，没有放不回的").toEqual([]);
    expect([await 电(p.id), await 电(q.id)]).toEqual(["13911110001", X]);
  });
  it.each([["老格", false], ["有行", true]])("移出留下那位再撤合成：%s", async (_, 有行) => {
    const a = await 客户({}, false);
    const p = await 人(a.id, "留", "13911110001"), q = await 人(a.id, "并", X);
    if (有行) await raw.contactMethod.create({ data: { customerId: a.id, contactId: q.id, kind: "phone", value: X, numberKey: X, formatStatus: "ok" } });
    const m = await 合人(p.id, q.id);
    expect(await detachContact(p.id)).toMatchObject({ ok: true });
    const 没 = await 撤(m);
    const 移出 = await raw.unassignedContact.findUnique({ where: { id: p.id } });
    expect(JSON.stringify(移出)).toContain(X);
    expect(没.map((x) => x.原因)).toContain("「并」的手机号没有还回来：合成后的那位已移出或删除。请到「未归属」联系人里找，找不到就重新填上");
  });
  it("留下那家在回收站：两种撤都拦下、写明先恢复，恢复后照样撤得回", async () => {
    const a = await 客户(甲号), b = await 客户(乙号);
    const m = await 并(a.id, b.id);
    await raw.customer.update({ where: { id: a.id }, data: { deletedAt: 走钟() } });
    expect(await 撤回合并(prisma, m, 乙, 走钟())).toMatchObject({ ok: false, error: expect.stringContaining("先恢复") });
    await raw.customer.update({ where: { id: a.id }, data: { deletedAt: null } });
    expect(await 撤(m)).toEqual([]);
    expect(await 档(b.id)).toEqual(乙号);
    const p = await 人(a.id, "留", "13911110001"), q = await 人(a.id, "并", X), n = await 合人(p.id, q.id);
    await raw.customer.update({ where: { id: a.id }, data: { deletedAt: 走钟() } });
    expect(await 撤回合并(prisma, n, 乙, 走钟())).toMatchObject({ ok: false, error: expect.stringContaining("先恢复") });
  });
});
