/**
 * T-0497 每人选结算口径 + 销售底价开关：固定、提成卡、提醒、按人设置、开关联动。
 * 口径：mech_get M-金额-06 / E-1149 b / 我方 E-1151 b。
 * 「财务管理」开着时提成基数只认财务确认后的结算金额（commission-db 固定实际提成），所以造数直接写已确认的结算三列。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "甲", email: "a@x", role: "ADMIN", title: "管理员", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 改按人提成比例 } from "@/packs/finance/ui/projects/commission-actions";
import { 读项目提成, 固定实际提成, 提醒补底价, 读底价提示 } from "@/packs/finance/lib/commission-db";
import { 读组织 } from "@/lib/enterprise/org";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";

const 键 = "entCommissionRatesByUser";
let 甲: string, 乙: string, 丙: string, 财务: string;
let 项目id: string;

const 开关 = async (选: boolean, 隐: boolean) => {
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", 选 ? true : undefined);
  await 写能力开关("settle-base-off", 隐 ? true : undefined);
};
const 设按人 = async (v: Record<string, unknown>) => {
  await prisma.setting.upsert({ where: { key: 键 }, update: { value: JSON.stringify(v) }, create: { key: 键, value: JSON.stringify(v) } });
  invalidateSettingsCache();
};
const 固 = () => prisma.$transaction((tx) => 固定实际提成(tx, 项目id));
const 行 = () => prisma.entCommission.findUnique({ where: { projectId: 项目id } });
const 卡 = async (我: { id: string; role: string } = { id: 甲, role: "ADMIN" }) => {
  const p = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
  return 读项目提成(我, p, [乙], await 读组织(), () => "名", prisma);
};
const 建订单 = async (负责人: string, 结算: number | null = 200000) =>
  (await prisma.project.create({
    data: {
      name: "订单项目", customerId: (await prisma.customer.findFirstOrThrow()).id, ownerId: 负责人, creatorId: 负责人, phase: "订单", node: "生产备货", amount: 0,
      ...(结算 == null ? {} : { settleAmount: 结算, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: new Date(0) }),
    },
  })).id;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  甲 = (await prisma.user.create({ data: { email: "jia", name: "甲", title: "", role: "ADMIN", password: "x" } })).id;
  乙 = (await prisma.user.create({ data: { email: "yi", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  丙 = (await prisma.user.create({ data: { email: "bing", name: "丙", title: "", role: "SALES", password: "x" } })).id;
  财务 = (await prisma.user.create({ data: { email: "cw", name: "财", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "director" }, { userId: 乙, bizRole: "sales" }, { userId: 丙, bizRole: "sales" }] });
  await prisma.customer.create({ data: { name: "客户", phone: "13800000001", salesOwnerId: 乙 } });
  mocks.user = { ...mocks.user, id: 甲, role: "ADMIN" };
  项目id = await 建订单(乙);
});

describe("固定：按口径", () => {
  it("乙选结算金额、比例 5%、没填底价：成交 200000 → 固定 10000，记口径、比例、币种", async () => {
    await 开关(true, false);
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 5 } });
    expect(await 固()).toBe(true);
    expect(await 行(), "期望固定 10000、口径结算金额").toMatchObject({ fixedMode: "结算金额", fixedRateAmount: 5, fixedDeal: 200000, fixedTotal: 10000, fixedCurrency: "CNY", basePrice: null });
  });
  it("选了结算金额但没配比例：不固定（待配比例），一行不写", async () => {
    await 开关(true, false);
    await 设按人({ [乙]: { 口径: "结算金额" } });
    expect(await 固()).toBe(false);
    expect((await 行())?.fixedAt ?? null).toBeNull();
  });
  it("没选过口径（老数据）：照旧按底价，底价 100000、成交 200000 → 2000 + 30000", async () => {
    await 开关(true, false);
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000 } });
    expect(await 固()).toBe(true);
    expect(await 行()).toMatchObject({ fixedTotal: 32000, fixedMode: null, fixedRateBase: 2, fixedRatePremium: 30 });
  });
  it("没选过口径又没填底价：照旧不固定", async () => {
    await 开关(true, false);
    expect(await 固()).toBe(false);
  });
  it("每人选关着：库里存了结算金额也按底价（没底价不固定），已存的留着", async () => {
    await 开关(false, false);
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 5 } });
    expect(await 固()).toBe(false);
    expect(JSON.parse((await prisma.setting.findUniqueOrThrow({ where: { key: 键 } })).value)[乙]).toMatchObject({ 口径: "结算金额", 结算金额比例: 5 });
  });
  it("隐底价开着不强制口径（T-0696）：没选过口径的乙仍按底价（底价 100000 → 2000 + 30000）；乙自己选了结算金额的才按结算金额", async () => {
    await 开关(true, true);
    await 设按人({ [乙]: { 结算金额比例: 4 } });
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000 } });
    expect(await 固()).toBe(true);
    expect(await 行()).toMatchObject({ fixedMode: null, fixedTotal: 32000 });
    await prisma.entCommission.delete({ where: { projectId: 项目id } });
    const 另 = await 建订单(乙);
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 4 } });
    await prisma.$transaction((tx) => 固定实际提成(tx, 另));
    expect(await prisma.entCommission.findUnique({ where: { projectId: 另 } })).toMatchObject({ fixedMode: "结算金额", fixedTotal: 8000 });
  });
  it("隐底价开着但每人选没开（父关）：不生效，按底价", async () => {
    await 写能力开关("finance-mgmt", true);
    await 写能力开关("settle-base-off", true);
    await 设按人({ [乙]: { 结算金额比例: 4 } });
    expect(await 固()).toBe(false);
  });
  it("已固定后改口径 / 改比例：已固定一分不动，提成卡实际还是 10000", async () => {
    await 开关(true, false);
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 5 } });
    await 固();
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 9 } });
    expect(await 固()).toBe(false);
    expect((await 行())?.fixedTotal).toBe(10000);
    const c = await 卡();
    expect(c?.口径).toBe("结算金额");
    expect(c?.结算金额实际?.合计, "按固定时的 5% 是 10000，不是按现在的 9% 的 18000").toBe(10000);
    expect(c?.结算金额预估?.合计, "现在的预估按 9%").toBe(18000);
    await 设按人({}); // 他又改回底价口径：已固定的仍是 10000
    expect((await 卡())?.结算金额实际?.合计).toBe(10000);
  });
  it("换负责人（没固定前）：按新负责人的口径，丙没选 = 底价、没底价不固定", async () => {
    await 开关(true, false);
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 5 } });
    await prisma.project.update({ where: { id: 项目id }, data: { ownerId: 丙 } });
    expect(await 固()).toBe(false);
  });
});

describe("提成卡 / 提醒", () => {
  it("结算金额口径：卡上口径、比例、预估 = 成交 × 比例；没底价也不标待补底价", async () => {
    await 开关(true, false);
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 5 } });
    const c = await 卡();
    expect(c).toMatchObject({ 口径: "结算金额", 结算金额比例: 5, 预估: null });
    expect(c?.结算金额预估?.合计).toBe(10000);
    expect(c?.待补底价).toBeUndefined();
  });
  it("结算金额口径没配比例：卡上结算金额预估 null、口径提示待配比例", async () => {
    await 开关(true, false);
    await 设按人({ [乙]: { 口径: "结算金额" } });
    const c = await 卡();
    expect(c).toMatchObject({ 口径: "结算金额", 结算金额比例: null, 结算金额预估: null });
  });
  it("口径是底价（默认）：卡和从前一样，口径 = 底价、待补底价照标", async () => {
    await 开关(true, false);
    const c = await 卡();
    expect(c).toMatchObject({ 口径: "底价", 待补底价: true });
    expect(c?.结算金额预估).toBeNull();
  });
  it("隐底价开着（T-0696）：选了结算金额口径的乙看自己的卡不给结算底价（项目底价 null、能填底价 false、隐底价 true）；总管理照给；按底价提成的乙本人能看能填", async () => {
    await 开关(true, true);
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 100000 } });
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 5 } });
    expect(await 卡({ id: 乙, role: "SALES" })).toMatchObject({ 项目底价: null, 能填底价: false, 隐底价: true, 口径: "结算金额" });
    expect(await 卡(), "总管理不藏").toMatchObject({ 项目底价: 100000, 口径: "结算金额" });
    expect((await 卡())?.隐底价).toBeUndefined();
    await 设按人({});
    expect(await 卡({ id: 乙, role: "SALES" }), "按底价的乙本人").toMatchObject({ 项目底价: 100000, 能填底价: true, 口径: "底价" });
    expect((await 卡({ id: 乙, role: "SALES" }))?.隐底价).toBeUndefined();
  });
  it("隐底价开着：销售（乙已选结算金额口径）看已按底价固定过的行（换口径前）只给合计，不带固定的底价、底价比例；币种仍按固定时的底价币种；总管理照给实际", async () => {
    await 开关(true, true);
    await 设按人({ [乙]: { 口径: "结算金额" } });
    await prisma.entCommission.create({
      data: { projectId: 项目id, basePrice: 100000, basePriceCurrency: "USD", fixedAt: new Date(0), fixedDeal: 200000, fixedBase: 100000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 32000 },
    });
    const c = await 卡({ id: 乙, role: "SALES" });
    expect(c?.实际, "底价口径的实际行（带底价和底价比例）不得带出").toBeNull();
    expect(c?.项目底价).toBeNull();
    expect(c?.结算金额实际, "只给合计").toMatchObject({ 成交金额: 200000, 结算金额比例: null, 合计: 32000 });
    expect(c?.币种, "提成是按 USD 底价币种固定的，不跟现在的成交币种 CNY").toBe("USD");
    expect((await 卡())?.实际, "总管理照给").toMatchObject({ 项目底价: 100000, 合计: 32000 });
  });
  it("隐底价关着：同一行照旧给实际（底价、比例都在），币种也是固定时的底价币种（对照）", async () => {
    await 开关(true, false);
    await prisma.entCommission.create({
      data: { projectId: 项目id, basePrice: 100000, basePriceCurrency: "USD", fixedAt: new Date(0), fixedDeal: 200000, fixedBase: 100000, fixedRateBase: 2, fixedRatePremium: 30, fixedTotal: 32000 },
    });
    const c = await 卡();
    expect(c?.实际).toMatchObject({ 项目底价: 100000, 合计: 32000, 比例: { 底价比例: 2, 溢价比例: 30 } });
    expect(c?.币种).toBe("USD");
  });
  it("头部「没填底价」提示：隐底价开着，销售（丙）看乙的项目不标、总管理照标、按底价的乙本人照标；乙选了结算金额口径谁看都不标；关着照标（对照）", async () => {
    const 取 = async (我: string, role = "SALES") => {
      const p = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
      return 读底价提示({ id: 我, role }, p, await 读组织(), prisma);
    };
    await 开关(true, true);
    expect(await 取(丙), "销售看别人的").toBeNull();
    expect(await 取(甲, "ADMIN"), "总管理").not.toBeNull();
    expect(await 取(乙), "按底价的负责人本人").not.toBeNull();
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 5 } });
    expect(await 取(甲, "ADMIN"), "乙按结算金额，谁都不标").toBeNull();
    await 设按人({});
    await 开关(true, false);
    expect(await 取(丙), "关着照标").not.toBeNull();
  });
  it("结算金额口径的人进订单：不发「补底价」提醒；底价口径照发给财务名单", async () => {
    await 开关(true, false);
    await prisma.setting.create({ data: { key: "enterprise.invoice_markers", value: JSON.stringify([甲]) } });
    invalidateSettingsCache();
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 5 } });
    expect(await prisma.$transaction((tx) => 提醒补底价(tx, 项目id))).toBe(0);
    const 丙项目 = await 建订单(丙);
    expect(await prisma.$transaction((tx) => 提醒补底价(tx, 丙项目))).toBe(1);
  });
});

describe("按人设置的写", () => {
  it("总管理存口径 + 比例，进操作记录（写口径前后）；没选过的人原样", async () => {
    await 开关(true, false);
    const r = await 改按人提成比例({ [乙]: { 底价比例: null, 溢价比例: null, 口径: "结算金额", 结算金额比例: 5 } });
    expect(r).toMatchObject({ ok: true, 变了: true });
    expect(JSON.parse((await prisma.setting.findUniqueOrThrow({ where: { key: 键 } })).value)).toEqual({ [乙]: { 口径: "结算金额", 结算金额比例: 5 } });
    const 记 = await prisma.auditLog.findFirstOrThrow({ where: { entityId: 键 } });
    expect(记.summary).toMatch(/口径.*底价.*结算金额/);
  });
  it("改回「底价」= 去掉口径；比例留着", async () => {
    await 开关(true, false);
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 5 } });
    await 改按人提成比例({ [乙]: { 底价比例: null, 溢价比例: null, 口径: "底价", 结算金额比例: 5 } });
    expect(JSON.parse((await prisma.setting.findUniqueOrThrow({ where: { key: 键 } })).value)).toEqual({ [乙]: { 结算金额比例: 5 } });
  });
  it("只交底价、溢价（每人选没开时设置页的交法）：库里已存的口径、结算金额比例原样留着", async () => {
    await 设按人({ [乙]: { 口径: "结算金额", 结算金额比例: 5 } });
    await 改按人提成比例({ [乙]: { 底价比例: 3, 溢价比例: null } });
    expect(JSON.parse((await prisma.setting.findUniqueOrThrow({ where: { key: 键 } })).value)).toEqual({ [乙]: { 底价比例: 3, 口径: "结算金额", 结算金额比例: 5 } });
  });
  it("不是总管理（销售）改：拒、库不动", async () => {
    await 开关(true, false);
    mocks.user = { ...mocks.user, id: 乙, role: "SALES" };
    const r = await 改按人提成比例({ [乙]: { 底价比例: null, 溢价比例: null, 口径: "结算金额", 结算金额比例: 5 } });
    expect(r).toMatchObject({ ok: false });
    expect(await prisma.setting.findUnique({ where: { key: 键 } })).toBeNull();
  });
  it("两个管理员先后改同一个人：整人条目以后存的为准，不同人的互不影响", async () => {
    await 开关(true, false);
    await 改按人提成比例({ [乙]: { 底价比例: null, 溢价比例: null, 口径: "结算金额", 结算金额比例: 5 } });
    await 改按人提成比例({ [乙]: { 底价比例: null, 溢价比例: null, 口径: "结算金额", 结算金额比例: 7 }, [丙]: { 底价比例: 1, 溢价比例: null } });
    expect(JSON.parse((await prisma.setting.findUniqueOrThrow({ where: { key: 键 } })).value)).toEqual({ [乙]: { 口径: "结算金额", 结算金额比例: 7 }, [丙]: { 底价比例: 1 } });
  });
});

describe("首页 AI 问数：提成表字段", () => {
  it("隐底价关着：有底价、定格底价；开着：底价、定格底价和三个比例都不给，提成总额、定格口径还在", async () => {
    const { 查询表 } = await import("@/lib/agent/query");
    await 开关(true, false);
    expect(Object.keys(查询表("提成").字段)).toEqual(expect.arrayContaining(["底价", "定格底价", "基础提成比例", "溢价提成比例", "提成总额", "定格口径", "结算金额提成比例"]));
    await 开关(true, true);
    const 开着 = Object.keys(查询表("提成").字段);
    for (const k of ["底价", "定格底价", "基础提成比例", "溢价提成比例", "结算金额提成比例"]) expect(开着, `隐底价开着不该有「${k}」`).not.toContain(k);
    expect(开着).toEqual(expect.arrayContaining(["提成总额", "定格口径"]));
    await 开关(false, true); // 父关：隐底价不生效
    expect(Object.keys(查询表("提成").字段)).toContain("底价");
  });
});
