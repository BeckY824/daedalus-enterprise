/**
 * T-0836：没开「隐藏结算底价」时，提成卡和 X³ 说「缺哪项费用」：自己看得到的点名，别的话不随公式里有没有自己看不到的费用变。
 * 数据都是编的；时间用固定基准毫秒，不代表哪一天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 算法设置键, 财务名单键 } from "@/packs/finance/lib/fee-algo";
import { 公式没固定找谁话 } from "@/lib/project/settle-words";
import { 读项目提成 } from "@/packs/finance/lib/commission-db";
import { 没算出来的提成 } from "@/packs/finance/lib/agent/commission-unfixed";
import { 确认结算 } from "@/packs/finance/lib/settle-write";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 财务: 人, 销管: 人, 甲: 人, 乙: 人;
let pid = "", 费 = "", 密费 = "";
const 基 = 1_700_013_600_000;
const 造人 = async (key: string, name: string, bizRole: string, managerId?: string, role = "SALES"): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 公 = async (u: 人) => { const p = await prisma.project.findUniqueOrThrow({ where: { id: pid } }); return (await 以(u, async () => 读项目提成(u, p, [乙.id], await 权限组织(), () => "", prisma)))!.公式!; };
const X3 = async (u: 人) => (await 以(u, () => 没算出来的提成(u.id, [pid], {}, true)))?.项目[0]?.原因;
/** 「-居间费」= 减；都按 10% */
const 选公式 = async (...们: string[]) => {
  await setSetting("entCommissionFormulaByUser", { [甲.id]: { 版本: 1, 行: [{ 比例: 10, 项们: 们.map((x) => (x.startsWith("-") ? { 项: x.slice(1), 号: "-" } : { 项: x, 号: "+" })) }], 下限: null, 上限: null } });
  invalidateSettingsCache();
};
const 填 = (fieldId: string, amount: number, currency = "CNY") => prisma.entProjectFeeValue.create({ data: { projectId: pid, fieldId, amount, currency } });
const 清 = () => prisma.entProjectFeeValue.deleteMany();
const 漏了 = /编造密费|别的费用项|有费用项|USD/;

const 原财务 = [...开票列表财务];
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(1_700_013_600_000) });
  await resetDb();
  invalidateSettingsCache(); 清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "director", undefined, "ADMIN");
  财务 = await 造人("fin", "测试财务", "admin");
  销管 = await 造人("mgr", "测试销管", "sales_mgr");
  甲 = await 造人("s1", "测试甲", "sales", 销管.id);
  乙 = await 造人("s2", "测试乙", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting("entCommissionRatesByUser", { [甲.id]: { 口径: "公式" } });
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "", salesOwnerId: 甲.id } });
  pid = (await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 100000, contractCurrency: "CNY", brokerFee: null, otherFee: 0, settleAmount: 100000, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: new Date(基) } })).id;
  await prisma.projectMember.create({ data: { projectId: pid, userId: 乙.id, inviteStatus: "JOINED" } });
  await prisma.entCommission.create({ data: { projectId: pid, basePrice: 70000, basePriceCurrency: "CNY", updatedById: 甲.id } });
  费 = (await prisma.entCustomFeeField.create({ data: { name: "编造运费", fillRoles: "[\"sales\"]" } })).id;
  密费 = (await prisma.entCustomFeeField.create({ data: { name: "编造密费", fillRoles: "[\"director\"]", viewRoles: "[\"director\"]" } })).id;
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(async () => {
  开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id);
  vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围();
});

/** 看不到「编造密费」的四种人 */
const 看不全的 = () => [甲, 乙, 销管, 财务];
/** 同一个人在「公式里没有密费」和「有密费」时听到的 [后, 没数, X³] */
const 听 = async (u: 人) => { const f = await 公(u); return [f.后, f.没数, await X3(u)]; };

describe("公式里有没有看不到的费用，听到的话一字不差", () => {
  it("看得到的空着：点名；看不到的那项加进来、空着、填了，都是同一句，提成卡和 X³ 一样", async () => {
    for (const u of 看不全的()) {
      await 清(); await 选公式("合同金额", "-居间费", `-费用:${费}`);
      const 只有看得到的 = await 听(u);
      expect(只有看得到的[0], u.name).toMatch(/居间费、编造运费没填.*填 0.*还没固定的，请找总管理或财务核对/);
      expect(只有看得到的[2], u.name).toBe(只有看得到的[0]);
      await 选公式("合同金额", "-居间费", `-费用:${费}`, `-费用:${密费}`);
      expect(await 听(u), u.name).toEqual(只有看得到的);
      await 填(密费, 0);
      expect(await 听(u), u.name).toEqual(只有看得到的);
    }
  });
  it("看得到的都填了：只缺看不到的，和什么都不缺是同一句", async () => {
    await prisma.project.update({ where: { id: pid }, data: { brokerFee: 0 } });
    for (const u of 看不全的()) {
      await 选公式("合同金额", "-居间费");
      const 不缺 = await 听(u);
      expect(不缺, u.name).toEqual([公式没固定找谁话, undefined, 公式没固定找谁话]);
      await 选公式("合同金额", "-居间费", `-费用:${密费}`);
      expect(await 听(u), u.name).toEqual(不缺);
    }
  });
  it("合同金额没填：说合同金额；不承诺补上就固定；有没有看不到的都一样", async () => {
    await prisma.project.update({ where: { id: pid }, data: { brokerFee: 0, contractAmount: null } });
    for (const u of 看不全的()) {
      await 选公式("合同金额");
      const 没密 = await 听(u);
      expect(没密[1], u.name).toBe("合同金额没填");
      expect(没密[0], u.name).toMatch(/还没固定的，请找总管理或财务核对/);
      expect(没密.join(), u.name).not.toContain("自动固定");
      await 选公式("合同金额", `-费用:${密费}`);
      expect(await 听(u), u.name).toEqual(没密);
      await 选公式("结算金额", `-费用:${密费}`, "合同金额");
      await 填(密费, 5, "USD");
      expect(await 听(u), u.name).toEqual(没密);
      await 清();
    }
  });
  it("卡在看不到的那项的币种上：不说是费用；看得到的那项币种不对照样点名，不被看不到的盖住", async () => {
    await prisma.project.update({ where: { id: pid }, data: { brokerFee: 0 } });
    await 填(密费, 5, "USD");
    await 选公式("合同金额", `-费用:${密费}`);
    for (const u of 看不全的()) {
      const 话 = await 听(u);
      expect(话.join(), u.name).toMatch(/算不出来，请找总管理或财务核对/);
      expect(话.join(), u.name).not.toMatch(漏了);
    }
    await 填(费, 5, "EUR");
    await 选公式("合同金额", `-费用:${密费}`, `-费用:${费}`);
    for (const u of 看不全的()) {
      expect((await 公(u)).没数, u.name).toContain("「编造运费」是 EUR");
      expect((await 听(u)).join(), u.name).not.toMatch(漏了);
    }
  });
  it("可开票金额里减的费用币种不同：不说有几项（会把看不到的数进去）", async () => {
    await prisma.project.update({ where: { id: pid }, data: { brokerFee: 0 } });
    await setSetting(算法设置键, { 模式: "算法", 居间费: true, 其他费用: true, 勾的字段: [费, 密费] }); invalidateSettingsCache();
    await 填(费, 0); await 填(密费, 5, "USD");
    await 选公式("可开票金额");
    expect((await 公(管)).没数).toContain("有 1 项费用的币种");
    for (const u of 看不全的()) expect((await 听(u)).join(), u.name).not.toMatch(/项费用|USD|编造/);
  });
});

describe("确认结算那一刻的提示：按点确认的人遮，和他在提成卡、X³ 上听到的同一份", () => {
  const 确认 = async (u: 人) => {
    await prisma.project.update({ where: { id: pid }, data: { settleStatus: "待确认", settleConfirmedAt: null } });
    const r = await 以(u, () => 确认结算(u, pid, { 结算金额: 100000, 币种: "CNY", 底价: 70000 }));
    if (!r.ok) throw new Error(r.error);
    expect(r.固定了提成).toBe(false);
    return r.没固定原因;
  };
  it("财务看不到的费用是外币、空着：不出名字和币种；看得到的照样点名", async () => {
    await prisma.project.update({ where: { id: pid }, data: { brokerFee: 0 } });
    await 填(密费, 5, "USD");
    await 选公式("合同金额", `-费用:${密费}`);
    const 外币 = await 确认(财务);
    expect(外币).toMatch(/算不出来/);
    expect(外币).not.toMatch(漏了);
    expect(外币).toBe(await X3(财务));
    await 选公式("合同金额", `-费用:${密费}`, `-费用:${费}`);
    const 两项 = await 确认(财务);
    expect(两项).toContain("编造运费没填");
    expect(两项).not.toMatch(漏了);
    await 清();
    await prisma.project.update({ where: { id: pid }, data: { contractAmount: null } });
    await 选公式("合同金额", `-费用:${密费}`);
    const 空着 = await 确认(财务);
    expect(空着).toContain("合同金额没填");
    expect(空着).not.toMatch(漏了);
    expect(空着).toBe(await X3(财务));
  });
  it("系统管理员、看得到全部费用的财务照旧点名", async () => {
    await prisma.project.update({ where: { id: pid }, data: { brokerFee: 0 } });
    await 填(密费, 5, "USD");
    await 选公式("合同金额", `-费用:${密费}`);
    expect(await 确认(管)).toContain("「编造密费」是 USD");
    await prisma.entCustomFeeField.update({ where: { id: 密费 }, data: { fillRoles: JSON.stringify([财务名单键, "director"]) } });
    expect(await 确认(财务)).toContain("「编造密费」是 USD");
  });
  it("X³ 把「请找谁核对」只说一遍", async () => {
    await prisma.project.update({ where: { id: pid }, data: { brokerFee: 0 } });
    await 填(密费, 5, "USD");
    for (const 们 of [["合同金额", `-费用:${密费}`], ["合同金额", `-费用:${密费}`, `-费用:${费}`]]) {
      await 选公式(...们);
      for (const u of 看不全的()) expect((await X3(u))!.match(/请找总管理或财务核对/g), u.name).toHaveLength(1);
    }
  });
});

it("什么都看得到的人（系统管理员）照旧全点名、说清怎么才固定；财务看得到全部费用时也一样", async () => {
  await 选公式("合同金额", "-居间费", `-费用:${密费}`);
  const 全 = "居间费、编造密费没填，填上才自动固定提成，没有就填 0";
  expect((await 公(管)).后).toBe(全);
  await prisma.entCustomFeeField.update({ where: { id: 密费 }, data: { fillRoles: JSON.stringify([财务名单键, "director"]) } });
  expect((await 公(财务)).后).toBe(全);
});
