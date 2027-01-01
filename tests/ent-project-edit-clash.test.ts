/** 编辑项目：后存的不许悄悄盖掉别人刚改的（打开时看到的，lib/project-core/edit-seen.ts）。人名、项目全是编的 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 桩 = vi.hoisted(() => ({ 我: "" }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => {
  const 谁 = async () => ({ id: 桩.我, name: `名${桩.我}`, email: `${桩.我}@t`, role: "SALES", title: "", avatar: null });
  return { ...(await 原<object>()), requireUser: 谁, getCurrentUser: 谁 };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 编辑项目 } from "@/app/(app)/projects/actions";
import { 角色字典, 异常类别字典 } from "@/lib/project/db";
import { 可选原因们 } from "@/lib/project/blocker";
import { 改过的键 } from "@/lib/project-core/edit-seen";
import { 规则 } from "@/lib/enterprise/rules";
import { 字段权限key } from "@/lib/enterprise/field-perm-table";

const 现在 = new Date("2001-01-31T04:00:00.000Z");
const 甲 = "ec_owner", 乙 = "ec_admin";
const 用 = async <T,>(人: string, fn: () => Promise<T>) => { 桩.我 = 人; 忘掉企业版范围(); return 以谁的身份(人, fn); };
let 号 = "";
const 库 = () => prisma.project.findUniqueOrThrow({ where: { id: 号 } });
const 存 = (人: string, patch: Parameters<typeof 编辑项目>[1]) => 用(人, () => 编辑项目(号, patch));

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  for (const [id, bizRole] of [[甲, "sales_mgr"], [乙, "director"]] as const) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@t`, password: "x", title: "", role: "SALES" } });
    await prisma.entMember.create({ data: { userId: id, bizRole } });
  }
  await 角色字典();
  await 异常类别字典();
  await 可选原因们();
  const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000021", salesOwnerId: 甲 } });
  号 = (await prisma.project.create({ data: { name: "编造项目", customerId: c.id, ownerId: 甲, creatorId: 甲, phase: "线索", node: "潜客培育", amount: 100, currency: "CNY" } })).id;
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("编辑项目撞车", () => {
  it("两人改不同的格，两边都留下", async () => {
    expect(await 存(甲, { remark: "甲的备注", 看到的: { remark: null } })).toMatchObject({ ok: true });
    expect(await 存(乙, { dealDemand: "乙的需求", 看到的: { dealDemand: null } })).toMatchObject({ ok: true });
    expect(await 库()).toMatchObject({ remark: "甲的备注", dealDemand: "乙的需求" });
  });

  it("同一格别人改过：整次不写，说清哪一格、现值、谁改的；用我的（带上现值再交）能存", async () => {
    await 存(甲, { remark: "甲的备注", 看到的: { remark: null } });
    const r = await 存(乙, { remark: "乙的备注", dealDemand: "顺带的", 看到的: { remark: null, dealDemand: null } });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("甲的备注"), 撞: { 现: { remark: "甲的备注" }, 格: [{ 键们: ["remark"], 名: "备注", 话: "甲的备注", 谁: `名${甲}` }] } });
    expect(await 库()).toMatchObject({ remark: "甲的备注", dealDemand: null });
    expect(await 存(乙, { remark: "乙的备注", 看到的: { remark: "甲的备注" } })).toMatchObject({ ok: true });
    expect((await 库()).remark).toBe("乙的备注");
  });

  it("金额连币种、负责人同样拦；业务线认得出列名", async () => {
    await 存(甲, { amount: 200, currency: "CNY", 看到的: { amount: 100, currency: "CNY" } });
    expect(await 存(乙, { amount: 100, currency: "USD", 看到的: { amount: 100, currency: "CNY" } })).toMatchObject({ ok: false, 撞: { 格: [{ 键们: ["amount", "currency"], 话: "200 CNY" }] } });
    expect(await 库()).toMatchObject({ amount: 200, currency: "CNY" });
    await prisma.project.update({ where: { id: 号 }, data: { bizLine: "内贸" } });
    expect(await 存(乙, { 业务线: "外贸", 看到的: { 业务线: null } })).toMatchObject({ ok: false, 撞: { 格: [{ 键们: ["业务线"], 话: "内贸" }] } });
  });

  it("负责人被别人换过：后来的转给不写", async () => {
    await prisma.user.create({ data: { id: "ec_third", name: "名第三", email: "t@t", password: "x", title: "", role: "SALES" } });
    await prisma.entMember.create({ data: { userId: "ec_third", bizRole: "sales", line: "内贸" } }); // 同线，跨线拦在撞车前面
    await prisma.project.update({ where: { id: 号 }, data: { ownerId: 乙 } });
    expect(await 存(乙, { ownerId: "ec_third", 看到的: { ownerId: 甲 } })).toMatchObject({ ok: false, 撞: { 格: [{ 键们: ["ownerId"], 话: `名${乙}` }] } });
    expect((await 库()).ownerId).toBe(乙);
  });

  it("同一瞬间两人改同一格，只成一个", async () => {
    桩.我 = 甲;
    忘掉企业版范围();
    const 果 = await 以谁的身份(甲, () => Promise.all(["一", "二"].map((v) => 编辑项目(号, { remark: v, 看到的: { remark: null } }))));
    expect(果.filter((r) => r.ok)).toHaveLength(1);
  });

  it("旧页面整份提交（没带看到的）：会改动任何一格就不收，原样交回照旧成功", async () => {
    await 存(甲, { remark: "甲的备注", 看到的: { remark: null } });
    const 整份 = { name: "编造项目", ownerId: 甲, amount: 100, currency: "CNY", remark: "", contactId: null };
    expect(await 存(乙, 整份)).toMatchObject({ ok: false, error: expect.stringContaining("旧版本") });
    expect((await 库()).remark).toBe("甲的备注");
    expect(await 存(乙, { ...整份, remark: "甲的备注" })).toMatchObject({ ok: true });
  });

  it("金额和币种算一组：本人只改了金额、别人换了币种，拦下；用我的（带现值）能存", async () => {
    for (const [数, 币] of [["amount", "currency"], ["contractAmount", "contractCurrency"], ["depositAmount", "depositCurrency"]] as const) {
      await prisma.project.update({ where: { id: 号 }, data: { [数]: 100, [币]: "USD" } });
      const 改 = { [数]: 900, [币]: "USD" };
      expect(await 存(乙, { ...改, 看到的: { [数]: 100, [币]: "CNY" } })).toMatchObject({ ok: false, 撞: { 格: [{ 键们: [数, 币], 话: "100 USD" }] } });
      expect(await 库()).toMatchObject({ [数]: 100, [币]: "USD" });
      expect(await 存(乙, { ...改, 看到的: { [数]: 100, [币]: "USD" } })).toMatchObject({ ok: true });
      expect(await 库()).toMatchObject({ [数]: 900, [币]: "USD" });
    }
  });

  it("谁改的：只改币种也写最后改的那个人", async () => {
    await 存(乙, { amount: 200, 看到的: { amount: 100 } });
    await 存(甲, { currency: "USD", 看到的: { currency: "CNY" } });
    expect(await 存(乙, { amount: 300, currency: "CNY", 看到的: { amount: 100, currency: "CNY" } })).toMatchObject({ ok: false, 撞: { 格: [{ 谁: `名${甲}` }] } });
  });

  it("撞车提示里联系人名夹的号码照打码给", async () => {
    const { customerId } = await 库();
    const 号码 = "13900000077";
    const [a, b] = await Promise.all([`编造人${号码}`, "编造另一位"].map((name) => prisma.contact.create({ data: { name, customerId } })));
    await prisma.project.update({ where: { id: 号 }, data: { contactId: a.id } });
    for (const [key, value] of [[规则.字段权限.key, "true"], [字段权限key, JSON.stringify({ 电话: { sales_mgr: "藏" } })]]) await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
    invalidateSettingsCache();
    const r = await 存(甲, { contactId: b.id, 看到的: { contactId: null } });
    expect(r).toMatchObject({ ok: false, 撞: { 格: [{ 键们: ["contactId"] }] } });
    expect(JSON.stringify(r)).not.toContain(号码);
  });

  it("只挑改过的格，连在一起的一起带", () => {
    const 原 = { name: "a", remark: null, amount: 1, currency: "CNY", addrProvince: "x", addrCity: "y", location: "z" };
    expect(改过的键(原, { ...原, remark: "" })).toEqual([]);
    expect(改过的键(原, { ...原, currency: "USD", addrCity: "w" })).toEqual(["amount", "currency", "addrProvince", "addrCity"]);
  });
});
