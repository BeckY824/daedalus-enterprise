import { readFileSync, readdirSync } from "node:fs";
/**
 * T-0698 溢价按金额分档、累进（Even E-1508 02、E-1513 第 5 条、E-1540 第 6 题）。
 * 口径：每一段只对落在那一段的钱计；外币按成交币种的赢单日汇率把档界折成原币再分段，提成仍是项目币种；
 * 单一比例的人、溢价为 0 的一分不差照旧；已固定的只用固定时自己存的档和汇率。
 * 数据都是编的；时间一律用注入的固定时钟（基 + 分钟）；汇率取数注入假源，不连网。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 取率 = vi.hoisted(() => ({ rate: null as number | null }));
vi.mock("@/packs/finance/lib/payment-fx-db", async (原) => ({
  ...(await 原<object>()),
  取回款汇率: async (_币: string, 日: string) => (取率.rate == null ? { ok: false, reason: "network" } : { ok: true, 列: { fxRate: 取率.rate, fxRateDay: 日 } }),
}));

import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认结算, 撤销确认结算 } from "@/packs/finance/lib/settle-write";
import { 没固定的原因 } from "@/packs/finance/lib/settle-unfixed";
import { 录赢单汇率, 重取赢单汇率, 补取赢单汇率 } from "@/packs/finance/lib/order-fx-db";
import { 读项目提成, 更正实际提成 } from "@/packs/finance/lib/commission-db";
import { 改按人提成比例 } from "@/packs/finance/ui/projects/commission-actions";
import { 提成项目数 } from "@/packs/finance/lib/commission-tiers-db";
import { 查询表, 认字段, 底价已隐藏话 } from "@/lib/agent/query";
import { 项目口of } from "@/packs/project-steps";
import { 包没装 } from "@/lib/packs-off";
import { 遮日志底价 } from "@/packs/finance/lib/base-price-log-mask";
import { TOOLS } from "@/lib/agent/tools";
import { 没固定原因 } from "@/lib/project-core/settle-words";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 算提成, 算分档溢价, 溢价分档问题, 规整按人提成比例, 取提成比例, 分到每人, 默认提成比例, 两位, 看到的溢价of, 固定行说明, type 溢价档 } from "@/packs/finance/lib/commission";

const 两档: 溢价档[] = [{ 起: 0, 比例: 30 }, { 起: 100000, 比例: 40 }];
const 比 = (溢价分档: 溢价档[]) => ({ 底价比例: 2, 溢价比例: null, 溢价分档 });
const 溢提 = (溢价: number, 档 = 两档, 率: number | null = 1) => 算提成(1_000_000 + 溢价, 1_000_000, 比(档), 率)?.溢价提成;

describe("一、算法（不碰库）", () => {
  it("用例 1：累进，每段只对落在那一段的钱计；恰好 10 万、过 1 分、过 1 元都不跳档", () => {
    for (const [溢, 应] of [[80000, 24000], [100000, 30000], [100000.01, 30000], [100001, 30000.4], [120000, 38000]] as const) expect(溢提(溢), `溢价 ${溢}`).toBe(应);
    expect(算提成(1_120_000, 1_000_000, 比(两档), 1)).toMatchObject({ 底价提成: 20000, 溢价提成: 38000, 合计: 58000 });
  });
  it("用例 2：三档，溢价 25 万 = 30,000 + 40,000 + 25,000", () => {
    const r = 算提成(1_250_000, 1_000_000, 比([...两档, { 起: 200000, 比例: 50 }]), 1)!;
    expect(r.溢价提成).toBe(95000);
    expect(r.分档!.map((x) => x.提成)).toEqual([30000, 40000, 25000]);
  });
  it("用例 3：单一比例和改前的式子逐分相同（人民币、外币缺汇率、低于底价都一样），没有分档明细", () => {
    // 改前的式子原样抄在这里对拍
    const 旧 = (成交: number, 底价: number, a: number, b: number) => {
      const 溢 = Math.max(0, 两位(成交 - 底价));
      const 底提 = 两位(((成交 > 0 && 成交 < 底价 ? 成交 : 底价) * a) / 100), 溢提 = 两位((溢 * b) / 100);
      return { 成交金额: 成交, 项目底价: 底价, 项目溢价: 溢, 底价提成: 底提, 溢价提成: 溢提, 合计: 两位(底提 + 溢提) };
    };
    for (let i = 0; i < 4000; i++) {
      const 成交 = ((i * 7919) % 30_000_000) / 100, 底价 = ((i * 104729) % 25_000_000) / 100, a = (i % 1000) / 100, b = ((i * 37) % 10000) / 100;
      for (const 率 of [undefined, null, 1, 7.1]) expect(算提成(成交, 底价, { 底价比例: a, 溢价比例: b }, 率)).toEqual(旧(成交, 底价, a, b));
    }
    expect(算提成(90000, 100000, 比(两档), 1)).toMatchObject({ 底价提成: 1800, 溢价提成: 0, 合计: 1800, 分档: [] });
  });
  it("用例 4、5：外币把档界折成原币再分段，提成是美元；没过档界和单一比例逐分相同", () => {
    const r = 算提成(120000, 100000, 比(两档), 7.1)!;
    expect(r).toMatchObject({ 底价提成: 2000, 溢价提成: 6591.55, 合计: 8591.55, 档汇率: 7.1 });
    expect(两位(r.分档!.reduce((a, x) => a + x.金额, 0))).toBe(20000);
    expect(两位(r.分档!.reduce((a, x) => a + x.提成, 0))).toBe(6591.55);
    expect(溢提(10000, 两档, 7.1)).toBe(3000);
    expect(溢提(10000, 两档, 7.1)).toBe(算提成(1_010_000, 1_000_000, { 底价比例: 2, 溢价比例: 30 })!.溢价提成);
  });
  it("用例 7（算法）：分档 + 溢价大于 0 而没汇率 = 不出数；溢价 0 照旧出数", () => {
    for (const 率 of [null, undefined, 0, Number.NaN]) expect(算提成(120000, 100000, 比(两档), 率)).toBeNull();
    expect(算提成(100000, 100000, 比(两档), null)).toMatchObject({ 溢价提成: 0, 合计: 2000 });
  });
  it("用例 13：各段原值相加只取整一次；明细相加等于合计（尾差在最后一段）", () => {
    const r = 算分档溢价(100000.29, [{ 起: 0, 比例: 33.33 }, { 起: 50000.5, 比例: 37.77 }, { 起: 100000, 比例: 40.01 }], 1);
    expect(r.溢价提成).toBe(35550.09);
    expect(两位(r.明细.reduce((a, x) => a + x.提成, 0))).toBe(35550.09);
    expect(两位(r.明细.reduce((a, x) => a + x.金额, 0))).toBe(100000.29);
  });
  it("人民币两档 10 万到 12 万抽样：和整数算法（分 × 万分比）一分不差", () => {
    for (let 分 = 10_000_000; 分 <= 12_000_000; 分 += 997) {
      const 精 = 10_000_000 * 3000 + (分 - 10_000_000) * 4000; // 分 × 万分比，都是整数、远小于 2^53
      const 应 = Math.floor((精 + 5000) / 10000) / 100;
      expect(溢提(分 / 100), `溢价 ${分 / 100}`).toBe(应);
    }
  });
  it("用例 14：58,000 分给组员 30% = 17,400，负责人 40,600", () => {
    expect(分到每人(58000, "长", [{ userId: "员", percent: 30 }], new Set(["员"])).map((x) => x.金额)).toEqual([40600, 17400]);
  });
  it("档位表的规矩：第一档从 0 起、严格递增、最多两位小数、比例 0–100；比例可以比上一档低", () => {
    expect(溢价分档问题(两档)).toBeNull();
    expect(溢价分档问题([{ 起: 0, 比例: 40 }, { 起: 1, 比例: 0 }])).toBeNull();
    for (const [坏, 话] of [
      [[{ 起: 1, 比例: 30 }], "第 1 档要从 0 元起"], [[两档[0], { 起: 0, 比例: 40 }], "第 2 档的起点要比上一档大"],
      [[两档[0], { 起: 1.234, 比例: 40 }], "第 2 档的起点最多两位小数"], [[两档[0], { 起: 5, 比例: 101 }], "第 2 档的比例要在 0% 到 100% 之间"],
      [[两档[0], { 起: null, 比例: 1 }], "第 2 档的起点要填一个数"], [[], "溢价分档的格式不对，刷新再试"], ["x", "溢价分档的格式不对，刷新再试"],
    ] as const) expect(溢价分档问题(坏)).toBe(话);
  });
  it("用例 15（规整）：坏的档位表标成坏，不退回业务线比例；只有一档 = 单一比例", () => {
    const 三套 = { 内贸: 默认提成比例, 外贸: 默认提成比例, 不限: 默认提成比例 };
    const 坏 = 规整按人提成比例({ u: { 底价比例: 3, 溢价分档: [{ 起: 0, 比例: "三十" }] } });
    expect(坏).toEqual({ u: { 底价比例: 3, 溢价分档坏: true } });
    expect(取提成比例(三套, 坏, "u", null).比例).toEqual({ 底价比例: 3, 溢价比例: null, 分档坏: true });
    expect(算提成(120000, 100000, 取提成比例(三套, 坏, "u", null).比例, 1)).toBeNull();
    expect(规整按人提成比例({ u: { 溢价分档: [{ 起: 0, 比例: 35 }] } })).toEqual({ u: { 溢价比例: 35 } });
  });
});

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 财务: 人, 销管: 人, 甲: 人, 乙: 人, 系统管: 人;
let pid = "";
const 基 = 1_950_000_000_000; // 固定基准毫秒，不代表哪一天
const 时 = (分: number) => new Date(基 + 分 * 60_000);
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 存的 = async () => JSON.parse((await prisma.setting.findUnique({ where: { key: "entCommissionRatesByUser" } }))?.value ?? "{}");
const 设 = async (v: Record<string, unknown>) => {
  const value = JSON.stringify(v);
  await prisma.setting.upsert({ where: { key: "entCommissionRatesByUser" }, update: { value }, create: { key: "entCommissionRatesByUser", value } });
  invalidateSettingsCache();
};
const 行 = () => prisma.entCommission.findUniqueOrThrow({ where: { projectId: pid } });
const 项 = () => prisma.project.findUniqueOrThrow({ where: { id: pid } });
const 卡 = async (u: 人 = 管) => (await 以(u, async () => 读项目提成(u, await prisma.project.findUniqueOrThrow({ where: { id: pid } }), [], await 权限组织(), () => "某人", prisma)))!;
const 汇率开 = (on: boolean) => 写能力开关("payment-fx", on ? true : undefined);
/** 订单项目：底价、结算填好待确认 */
const 摆 = async (币: string, 底价: number, 结算: number, 补: Record<string, unknown> = {}) => {
  await prisma.project.update({ where: { id: pid }, data: { currency: 币, contractAmount: 结算, contractCurrency: 币, settleAmount: 结算, settleCurrency: 币, settleStatus: "待确认", ...补 } });
  await prisma.entCommission.upsert({ where: { projectId: pid }, create: { projectId: pid, basePrice: 底价, basePriceCurrency: 币 }, update: { basePrice: 底价, basePriceCurrency: 币 } });
};
const 确认 = async (分 = 1) => {
  const p = await 项(), c = await 行();
  return 以(财务, () => 确认结算(财务, pid, { 结算金额: p.settleAmount!, 币种: p.settleCurrency!, 底价: c.basePrice }, 时(分)));
};
const 率 = (currency: string, rate: number | null) => prisma.entProjectFx.upsert({ where: { projectId_currency: { projectId: pid, currency } }, create: { projectId: pid, currency, rate, day: "D" }, update: { rate } });
const 原财务 = [...开票列表财务];

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache(); 清能力缓存();
  取率.rate = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  系统管 = await 造人("sys", "测试系统管", "ADMIN", "admin");
  财务 = await 造人("fin", "测试财务", "SALES", "admin");
  销管 = await 造人("mgr", "测试销管", "SALES", "sales_mgr");
  甲 = await 造人("s1", "测试甲", "SALES", "sales");
  乙 = await 造人("s2", "测试乙", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 甲.id } });
  pid = (await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY" } })).id;
  await 写能力开关("finance-mgmt", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => {
  开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id);
  vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存();
});

describe("二、固定、已固定的不变", () => {
  it("人民币两档：确认结算固定 58,000，存下当时的档；比例那一列空、汇率空", async () => {
    await 设({ [甲.id]: { 溢价分档: 两档 } });
    await 摆("CNY", 1_000_000, 1_120_000);
    expect((await 卡(甲)).预估).toMatchObject({ 合计: 58000 });
    expect(await 确认()).toMatchObject({ ok: true, 固定了提成: true });
    const c = await 行();
    expect([c.fixedTotal, c.fixedRatePremium, JSON.parse(c.fixedPremiumTiers!), c.fixedTierFxRate]).toEqual([58000, null, 两档, null]);
    const t = await 卡(甲);
    expect(t.实际).toMatchObject({ 合计: 58000, 分档: [{ 档: 1, 金额: 100000, 比例: 30, 提成: 30000 }, { 档: 2, 金额: 20000, 比例: 40, 提成: 8000 }] });
    expect(固定行说明(t)).toBe("赢单时按 底价 2% / 溢价分 2 档 固定");
  });

  it("单一比例：固定出来的列和改前一样，新两列空", async () => {
    await 设({ [甲.id]: { 溢价比例: 35 } });
    await 摆("CNY", 1_000_000, 1_120_000);
    await 确认();
    expect(await 行()).toMatchObject({ fixedTotal: 62000, fixedRateBase: 2, fixedRatePremium: 35, fixedPremiumTiers: null, fixedTierFxRate: null });
  });

  it("用例 9：固定后改档、改汇率、改成坏的，都还是当时的数和档，不显示已更正；系统管理员更正过的照旧标出按算式", async () => {
    await 汇率开(true);
    await 设({ [甲.id]: { 溢价分档: 两档 } });
    await 摆("USD", 100000, 120000); await 率("USD", 7.1);
    await 确认();
    expect(await 行()).toMatchObject({ fixedTotal: 8591.55, fixedTierFxRate: 7.1 });
    for (const v of [{ 溢价分档: [两档[0], { 起: 5, 比例: 90 }] }, { 溢价比例: 1 }, { 溢价分档: "坏" }]) {
      await 设({ [甲.id]: v }); await 率("USD", 3);
      const t = await 卡();
      expect(t.实际).toMatchObject({ 合计: 8591.55, 比例: { 溢价分档: 两档 }, 档汇率: 7.1 });
      expect(t.实际!.按算式).toBeUndefined();
      expect(t.币种).toBe("USD");
    }
    await 汇率开(false);
    expect((await 卡()).实际).toMatchObject({ 合计: 8591.55 });
    await 以(管, () => 更正实际提成(管, pid, 9000, "编造原因"));
    expect((await 卡()).实际).toMatchObject({ 合计: 9000, 按算式: 8591.55 });
  });

  it("上线前固定的老行（新两列空）：照存的单一比例算，现在给他配了分档也不变", async () => {
    await 摆("CNY", 1_000_000, 1_120_000, { settleStatus: "已确认", settleConfirmedAt: 时(0) });
    await prisma.entCommission.update({ where: { projectId: pid }, data: { fixedAt: 时(0), fixedDeal: 1_120_000, fixedBase: 1_000_000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 56000 } });
    await 设({ [甲.id]: { 溢价分档: 两档 } });
    const t = await 卡();
    expect(t.实际).toMatchObject({ 合计: 56000, 溢价提成: 36000, 比例: { 底价比例: 2, 溢价比例: 30 } });
    expect([t.实际!.按算式, t.实际!.分档]).toEqual([undefined, undefined]);
  });

  it("用例 10：撤销确认不记「退回被更正过的」，两列清空；换单一比例再固定不带旧档", async () => {
    await 设({ [甲.id]: { 溢价分档: 两档 } });
    await 摆("CNY", 1_000_000, 1_120_000);
    await 确认(1);
    const p = await 项();
    expect(await 以(管, () => 撤销确认结算(管, pid, "编造原因", p.settleConfirmedAt!.getTime(), 时(2)))).toMatchObject({ ok: true, 退回提成: 1 });
    expect(await prisma.auditLog.count({ where: { summary: { contains: "被更正过" } } })).toBe(0);
    expect(await 行()).toMatchObject({ fixedAt: null, fixedTotal: null, fixedPremiumTiers: null, fixedTierFxRate: null });
    await 设({ [甲.id]: { 溢价比例: 30 } });
    await 确认(3);
    expect(await 行()).toMatchObject({ fixedTotal: 56000, fixedRatePremium: 30, fixedPremiumTiers: null });
  });

  it("用例 15：库里档位表坏了，不出数、不固定，说清要重配", async () => {
    await 设({ [甲.id]: { 溢价分档: [{ 起: 3, 比例: 30 }] } });
    await 摆("CNY", 1_000_000, 1_120_000);
    const t = await 卡();
    expect([t.预估, t.每人[0].金额, t.分档没数?.话]).toEqual([null, null, expect.stringContaining("重新配")]);
    expect(await 确认()).toMatchObject({ ok: true, 固定了提成: false, 没固定原因: expect.stringContaining("溢价分档认不出来") });
    expect((await 行()).fixedAt).toBeNull();
  });
});

describe("[M-金额-12] 三、外币比档的汇率", () => {
  it("用例 6：合同欧元、结算美元，两行率不同，用成交币种（美元）那行", async () => {
    await 汇率开(true);
    await 设({ [甲.id]: { 溢价分档: 两档 } });
    await 摆("USD", 100000, 120000, { contractCurrency: "EUR" });
    await 率("EUR", 100); await 率("USD", 7.1);
    await 确认();
    expect(await 行()).toMatchObject({ fixedTotal: 8591.55, fixedTierFxRate: 7.1 });
  });

  it("用例 7：分档 + 外币 + 开关关着（表里有旧率也不读）= 不出数、不固定，原因写明币种；换单一比例、换溢价 0 照旧固定", async () => {
    await 设({ [甲.id]: { 溢价分档: 两档 } });
    await 摆("USD", 100000, 120000); await 率("USD", 7.1);
    const t = await 卡();
    expect([t.预估, t.分档没数?.话]).toEqual([null, "缺 USD 的赢单日汇率，录上后才能按档算"]);
    expect(await 确认()).toMatchObject({ ok: true, 固定了提成: false, 没固定原因: expect.stringContaining("缺 USD 的赢单日汇率") });
    expect(await 没固定的原因(defaultClient, await 项())).toContain("缺 USD 的赢单日汇率");

    await prisma.project.update({ where: { id: pid }, data: { settleStatus: "待确认" } });
    await 设({ [甲.id]: { 溢价比例: 30 } });
    expect((await 卡()).预估).toMatchObject({ 合计: 8000 });
    expect(await 确认(2)).toMatchObject({ 固定了提成: true });
    expect(await 行()).toMatchObject({ fixedTotal: 8000, fixedTierFxRate: null });
  });
  it("用例 7（溢价 0）：分档 + 外币 + 没汇率，溢价为 0 照旧出数、照旧固定，汇率列空", async () => {
    await 设({ [甲.id]: { 溢价分档: 两档 } });
    await 摆("USD", 100000, 100000);
    expect((await 卡()).预估).toMatchObject({ 合计: 2000 });
    expect(await 确认()).toMatchObject({ 固定了提成: true });
    expect(await 行()).toMatchObject({ fixedTotal: 2000, fixedTierFxRate: null, fixedPremiumTiers: JSON.stringify(两档) });
    expect((await 卡()).实际).toMatchObject({ 合计: 2000 });
  });

  it("商机阶段：外币分档不出预估（退回来的旧率也不算），说进订单后才能算；人民币、单一比例照旧出", async () => {
    await 汇率开(true);
    await 设({ [甲.id]: { 溢价分档: 两档 } });
    await prisma.project.update({ where: { id: pid }, data: { phase: "商机", node: "方案报价", amount: 120000, currency: "USD" } });
    await prisma.entCommission.create({ data: { projectId: pid, basePrice: 100000, basePriceCurrency: "USD" } });
    await 率("USD", 7.1);
    const t = await 卡();
    expect([t.预估, t.分档没数]).toEqual([null, { 话: "进订单、取到赢单日汇率后才能按档算" }]);
    await 设({ [甲.id]: { 溢价比例: 30 } });
    expect((await 卡()).预估).toMatchObject({ 合计: 8000 });
  });

  const 摆缺率 = async () => {
    await 设({ [甲.id]: { 溢价分档: 两档 } });
    await 摆("USD", 100000, 120000);
    expect(await 确认(1)).toMatchObject({ 固定了提成: false }); // 开关打开之前就确认过的老单
    await 汇率开(true);
    await 率("USD", null);
  };
  const 补日志 = () => prisma.auditLog.findMany({ where: { action: "commission-autofix" } });
  it("用例 8（录）：财务录上汇率当场固定一次，留一条操作记录；再改汇率不变", async () => {
    await 摆缺率();
    expect(await 以(财务, () => 录赢单汇率(财务, pid, "USD", 7.1, 时(5), { 原因: "编造原因" }))).toMatchObject({ ok: true });
    expect(await 行()).toMatchObject({ fixedTotal: 8591.55, fixedTierFxRate: 7.1, fixedAt: 时(5) });
    expect((await 补日志()).map((x) => [x.userId, x.at.getTime()])).toEqual([[财务.id, 时(5).getTime()]]);
    await 以(财务, () => 重取赢单汇率(财务, pid, { now: () => 时(6) }));
    expect(await 补日志()).toHaveLength(1);
  });
  it("用例 8（重取、自动补取）：取到就固定；取不到不固定", async () => {
    await 摆缺率();
    await 以(财务, () => 重取赢单汇率(财务, pid, { now: () => 时(5) }));
    expect((await 行()).fixedAt).toBeNull();
    取率.rate = 7.1;
    expect(await 以(财务, () => 重取赢单汇率(财务, pid, { now: () => 时(6) }))).toMatchObject({ ok: true, 取到: true });
    expect(await 行()).toMatchObject({ fixedTotal: 8591.55, fixedAt: 时(6) });
  });
  it("用例 8（自动补取，没有操作人）：固定，操作人记系统；没确认的不固定", async () => {
    await 摆缺率();
    取率.rate = 7.1;
    await prisma.project.update({ where: { id: pid }, data: { settleStatus: "待确认" } });
    await 补取赢单汇率(pid, { now: () => 时(5) });
    expect((await 行()).fixedAt).toBeNull();
    await prisma.project.update({ where: { id: pid }, data: { settleStatus: "已确认" } });
    await 率("USD", null);
    await 补取赢单汇率(pid, { now: () => 时(6) });
    expect(await 行()).toMatchObject({ fixedTotal: 8591.55 });
    expect((await 补日志()).map((x) => x.userName)).toEqual(["系统"]);
  });
});

describe("四、设置怎么存", () => {
  const 看 = async (id: string) => 看到的溢价of(规整按人提成比例(await 存的())[id]);
  it("用例 11：改别人、只改甲的底价比例，甲的档都在；不认识的字段、离职的人、坏的档位表原样留着", async () => {
    await 设({ [甲.id]: { 溢价分档: 两档, 以后的字段: 1 }, 走了: { 溢价分档: 两档 }, [乙.id]: { 溢价分档: "坏", 口径: "结算金额" } });
    expect(await 以(财务, () => 改按人提成比例({ [甲.id]: { 底价比例: 3 }, [乙.id]: { 底价比例: 4 } }))).toEqual({ ok: true, 变了: true });
    expect(await 存的()).toEqual({ [甲.id]: { 底价比例: 3, 溢价分档: 两档, 以后的字段: 1 }, 走了: { 溢价分档: 两档 }, [乙.id]: { 底价比例: 4, 溢价分档: "坏", 口径: "结算金额" } });
  });

  it("用例 12：只改档位表存得进去，操作记录有前后整张表；只剩一档存回单一比例", async () => {
    await 设({ [甲.id]: { 溢价分档: 两档 } });
    const 新 = [两档[0], { 起: 100000, 比例: 45 }];
    expect(await 以(财务, async () => 改按人提成比例({ [甲.id]: { 溢价分档: 新, 看到的: await 看(甲.id) } }))).toEqual({ ok: true, 变了: true });
    expect(await 存的()).toEqual({ [甲.id]: { 溢价分档: 新 } });
    const 志 = (await prisma.auditLog.findMany({ where: { entity: "Setting" }, orderBy: { id: "asc" } })).at(-1)!;
    expect(志.summary).toBe("按人提成比例：测试甲 溢价 0 元起 30% / 100,000 元起 40% → 0 元起 30% / 100,000 元起 45%");
    expect(JSON.parse(志.detail!).改了[0]).toMatchObject({ 前: { 溢价分档: 两档 }, 后: { 溢价分档: 新 } });
    expect(await 以(财务, async () => 改按人提成比例({ [甲.id]: { 溢价分档: [{ 起: 0, 比例: 35 }], 看到的: await 看(甲.id) } }))).toMatchObject({ ok: true });
    expect(await 存的()).toEqual({ [甲.id]: { 溢价比例: 35 } });
  });

  it("用例 16：两人先后存同一人的档，后者整次被拒、库里是前者的；没带看到的也拒；两边都是单一比例照旧后存生效", async () => {
    await 设({ [甲.id]: { 溢价比例: 30 } });
    const 旧 = await 看(甲.id);
    const 先 = [两档[0], { 起: 100000, 比例: 45 }], 后 = [两档[0], { 起: 100000, 比例: 35 }];
    expect(await 以(财务, () => 改按人提成比例({ [甲.id]: { 溢价分档: 先, 看到的: 旧 } }))).toMatchObject({ ok: true });
    for (const x of [{ 溢价分档: 后, 看到的: 旧 }, { 溢价比例: 32 }, { 溢价比例: null, 看到的: 旧 }])
      expect(await 以(管, () => 改按人提成比例({ [乙.id]: { 底价比例: 9 }, [甲.id]: x }))).toEqual({ ok: false, error: "测试甲的溢价比例刚被别人改过，没存；请刷新页面再改" });
    expect(await 存的()).toEqual({ [甲.id]: { 溢价分档: 先 } });
    await 设({ [甲.id]: { 溢价比例: 30 } });
    expect(await 以(管, () => 改按人提成比例({ [甲.id]: { 溢价比例: 32 } }))).toEqual({ ok: true, 变了: true });
  });

  it("用例 17：销售、销售管理、系统管理员调保存接口被拒；档位表格式不对被拒", async () => {
    for (const u of [甲, 销管, 系统管]) expect(await 以(u, () => 改按人提成比例({ [甲.id]: { 溢价分档: 两档, 看到的: 看到的溢价of(null) } })), u.name).toMatchObject({ ok: false });
    expect(await 以(财务, () => 改按人提成比例({ [甲.id]: { 溢价分档: [两档[1]] } }))).toEqual({ ok: false, error: "有一个人：第 1 档要从 0 元起" });
    expect(await 以(财务, () => 改按人提成比例({ [甲.id]: { 溢价分档: 两档, 溢价比例: 3 } }))).toMatchObject({ ok: false });
    expect(await 存的()).toEqual({});
  });

  it("保存档位不触发补固定，也不动已固定的；影响数：没固定 1、已固定 0", async () => {
    await 摆("CNY", 1_000_000, 1_120_000);
    expect(await 以(财务, () => 提成项目数())).toEqual({ [甲.id]: { 没固定: 1, 已固定: 0 } });
    await 以(财务, () => 改按人提成比例({ [甲.id]: { 溢价分档: 两档, 看到的: 看到的溢价of(null) } }));
    expect((await 行()).fixedAt).toBeNull();
    await 确认();
    const 前 = await 行();
    await 以(财务, () => 改按人提成比例({ [甲.id]: { 溢价分档: null, 看到的: 看到的溢价of({ 溢价分档: 两档 }) } }));
    expect(await 行()).toEqual(前);
    expect(await 以(财务, () => 提成项目数())).toEqual({ [甲.id]: { 没固定: 0, 已固定: 1 } });
  });
});
describe("影响数不算异常状态的", () => {
  it("没固定的：异常状态不计、没有结局的和别的结局照计；已固定的照旧计", async () => {
    await 摆("CNY", 1_000_000, 1_120_000);
    const 数 = async () => (await 以(财务, () => 提成项目数()))[甲.id];
    expect((await 项()).result).toBeNull();
    expect(await 数()).toEqual({ 没固定: 1, 已固定: 0 });
    await prisma.project.update({ where: { id: pid }, data: { result: "异常状态" } });
    expect(await 数()).toBeUndefined();
    await prisma.project.update({ where: { id: pid }, data: { result: "交付结清" } });
    expect(await 数()).toEqual({ 没固定: 1, 已固定: 0 });
    await prisma.entCommission.update({ where: { projectId: pid }, data: { fixedAt: 时(1) } });
    await prisma.project.update({ where: { id: pid }, data: { result: "异常状态" } });
    expect(await 数()).toEqual({ 没固定: 0, 已固定: 1 });
  });
});

describe("五、隐藏结算底价开着", () => {
  const 问X3 = async (u: 人) => {
    忘掉企业版范围();
    const r = await 以(u, () => TOOLS.find((t) => t.name === "query_records")!.run({ 表: "提成" }, { userId: u.id, userName: u.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never)) as { data: { 提成没算出来的项目?: { 按原因: Record<string, number>; 项目: { 原因: string }[] } } };
    return { 原因: r.data.提成没算出来的项目?.项目.map((x) => x.原因), 字: JSON.stringify(r) };
  };
  it.each([
    ["缺汇率", { 溢价分档: 两档 }, "缺 USD 的赢单日汇率"],
    ["档位表坏了", { 溢价分档: [{ 起: 5, 比例: 1 }] }, "溢价分档认不出来"],
  ])("X³ 说没固定的原因（%s）：销售管理只听到说不准，负责人本人、财务听到原因；开关关着都说清", async (_名, 比例, 话) => {
    await 写能力开关("settle-pick", true); await 写能力开关("settle-base-off", true);
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 销管.id } });
    await 设({ [甲.id]: 比例 }); await 摆("USD", 100000, 120000);
    expect(await 确认()).toMatchObject({ 固定了提成: false });
    const 藏 = await 问X3(销管);
    expect(藏.原因).toEqual([没固定原因.说不准]);
    for (const 词 of ["赢单日汇率", "分档"]) expect(藏.字, 词).not.toContain(词);
    for (const u of [甲, 财务]) expect((await 问X3(u)).原因, u.name).toEqual([expect.stringContaining(话)]);
    await 写能力开关("settle-base-off", undefined);
    expect((await 问X3(销管)).原因).toEqual([expect.stringContaining(话)]);
  });
  it("操作日志「补上赢单日汇率…提成已固定」：藏底价的人看不到汇率那半句，财务照旧", async () => {
    await 写能力开关("settle-pick", true); await 写能力开关("settle-base-off", true);
    await 设({ [甲.id]: { 溢价分档: 两档 } }); await 摆("USD", 100000, 120000); await 确认();
    await 汇率开(true); await 率("USD", null);
    await 以(财务, () => 录赢单汇率(财务, pid, "USD", 7.1, 时(5), { 原因: "编造原因" }));
    const 志 = await prisma.auditLog.findMany({ where: { action: "commission-autofix" } });
    expect(志).toHaveLength(1);
    const org = await 权限组织();
    const [藏] = await 遮日志底价(销管, org, 志);
    expect(藏.summary).toMatch(/^项目「编造订单一」的提成已固定：/);
    expect(`${藏.summary}${藏.detail}`).not.toContain("汇率");
    expect(await 遮日志底价(财务, org, 志)).toEqual(志);
  });
  it("用例 17（读）：销售管理的提成卡只有合计，没有档位、明细、汇率；负责人本人、财务看得到", async () => {
    await 汇率开(true);
    await 写能力开关("settle-pick", true); await 写能力开关("settle-base-off", true);
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 销管.id } }); 忘掉企业版范围();
    await 设({ [甲.id]: { 溢价分档: 两档 } });
    await 摆("USD", 100000, 120000); await 率("USD", 7.1);
    const 查 = async (键: "预估合计" | "结算金额实际") => {
      const t = await 卡(销管), 字 = JSON.stringify(t);
      expect(t[键]).toEqual(键 === "预估合计" ? 8591.55 : expect.objectContaining({ 合计: 8591.55 }));
      for (const 词 of ["分档", "档汇率", "7.1", "100000"]) expect(字, 词).not.toContain(词);
    };
    await 查("预估合计");
    expect((await 卡(甲)).预估?.分档).toHaveLength(2);
    await 确认();
    await 查("结算金额实际");
    expect((await 卡(财务)).实际?.分档).toHaveLength(2);
  });
  it("缺汇率时不对藏底价的人说分没分档", async () => {
    await 写能力开关("settle-pick", true); await 写能力开关("settle-base-off", true);
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 销管.id } }); 忘掉企业版范围();
    await 设({ [甲.id]: { 溢价分档: 两档 } }); await 摆("USD", 100000, 120000);
    const t = await 卡(销管);
    expect([t.预估合计, t.分档没数]).toEqual([null, undefined]);
  });
  it("X³ 提成表：开着没有「溢价分档」这一列，问就说已隐藏；关着有", async () => {
    expect(Object.keys(查询表("提成").字段)).toContain("溢价分档");
    await 写能力开关("settle-pick", true); await 写能力开关("settle-base-off", true);
    expect(Object.values(查询表("提成").字段).map((f) => f.列)).not.toContain("fixedPremiumTiers");
    expect(() => 认字段("提成", "溢价分档")).toThrow(底价已隐藏话);
  });
  it("操作日志里的整张档位表对不该看的人整段遮掉", async () => {
    await 写能力开关("settle-pick", true); await 写能力开关("settle-base-off", true);
    await 以(管, () => 改按人提成比例({ [甲.id]: { 溢价分档: 两档, 看到的: 看到的溢价of(null) } }));
    const 志 = await prisma.auditLog.findMany({ where: { entity: "Setting" } });
    const [r] = await 遮日志底价(销管, await 权限组织(), 志);
    // 账号编号是随机串，碰巧带 30 / 40 会误红，比之前先去掉
    const 文 = `${r.summary}${r.detail}`.replaceAll(甲.id, "甲");
    expect(文).toContain("已隐藏");
    expect(文).not.toMatch(/30|40|100,?000/);
  });
  it("没装财务：开关全关、全开，系统管理员和财务看到的旧底价都是「已隐藏」；装着照旧原样", async () => {
    const 志 = [{ entity: "Project", entityId: "编造单", summary: "把结算底价从 81234 改成 95678", detail: JSON.stringify({ basePrice: 95678 }) }];
    for (const 开 of [false, true]) {
      await 写能力开关("settle-pick", 开); await 写能力开关("settle-base-off", 开);
      for (const u of [管, 财务]) { // 管 = 总管理，就是 是系统管理员 认的那位
        const [r] = await 以(u, async () => 项目口of(() => false).遮日志底价(u, await 权限组织(), 志));
        expect(`${r.summary}${r.detail}`, `${u.name} ${开}`).not.toMatch(/81234|95678/);
        expect(r.summary).toContain("已隐藏");
        expect(await 以(u, async () => 项目口of(() => true).遮日志底价(u, await 权限组织(), 志))).toEqual(志);
      }
    }
  });
  it("装机清单真写着没装财务：带底价、带提成的旧记录照样遮，不报错（T-1808 审一）", async () => {
    const 志 = [
      { entity: "Project", entityId: "编造单", summary: "把结算底价从 81234 改成 95678", detail: JSON.stringify({ basePrice: 95678 }) },
      { action: "clear-commission", entity: "Project", entityId: "编造单", summary: "退回提成 71234", detail: JSON.stringify({ 合计: 71234 }) },
    ];
    vi.stubEnv("CRM_PACKS_OFF", "财务");
    try {
      const 出 = await 以(管, async () => 项目口of((包) => !包没装(包)).遮日志底价(管, await 权限组织(), 志));
      expect(JSON.stringify(出)).not.toMatch(/81234|95678|71234/);
      expect(出.every((r) => r.summary.includes("已隐藏"))).toBe(true);
    } finally { vi.stubEnv("CRM_PACKS_OFF", ""); }
  });
  it("看操作日志的入口都从项目口遮，不直接引遮的函数", () => {
    const 直引 = readdirSync("src", { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f) && readFileSync(`src/${f}`, "utf8").includes('from "@/packs/finance/lib/base-price-log-mask"'));
    expect(直引).toEqual(["packs/project-steps.ts"]);
  });
});
