/**
 * 财务板块多收、款齐、别币种退款（T-1074 审查后修）。测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 种消息, 读了 } from "./helpers/notice-wiring";
import { 北京日, 北京时刻 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认回款, 撤销回款确认 } from "@/packs/finance/lib/proof-db";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 能力表 } from "@/lib/capability";
import { 存付款阶段, 调平付款阶段, type 阶段输入, 改冲抵, 阶段话 } from "@/packs/finance/lib/board/stage-db";
import { 付款情况, 退多收, 转抵多收 } from "@/packs/finance/lib/board/stage-view-db";
import { 填结算, 确认结算, 撤销确认结算 } from "@/packs/finance/lib/settle-write";
import { 退款话 } from "@/packs/finance/lib/board/refund-db";
import { 放行摆数 } from "@/packs/finance/lib/board/shipment-db";
import { 算一份 } from "@/packs/finance/lib/board/money";
import { 读钱 } from "@/packs/finance/lib/board/stage-db";
import { 建合同, 改合同 } from "@/lib/project/contracts-db";
import { 录赢单汇率, 重取赢单汇率 } from "@/packs/finance/lib/order-fx-db";
import { 确认退款, 作废退款单, 撤销退款确认 } from "@/packs/finance/ui/projects/id/finance/refund-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 别人: 人, 项目id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean | undefined) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 别人 = await 造人("s2", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", contractAmount: 1000, contractCurrency: "CNY" } })).id;
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天)); // 默认是开通后的新单
  invalidateSettingsCache();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

/** 相对 T0 第 n 天（北京日历）；T0 当天是周一，日(4) 是周五 */
const 日 = (n: number) => 北京日(new Date(T0 + n * 天));
const 存 = (行: 阶段输入[], u: 人 = 销售, 原因?: string) => 以(u, () => 存付款阶段(u, 项目id, 行, { 原因, 现在: new Date(T0) }));
const 段们 = () => prisma.entPaymentStage.findMany({ where: { projectId: 项目id, voidedAt: null }, orderBy: { sort: "asc" } });
const 金额 = async () => (await 段们()).map((s) => s.amount);
const 到账 = async (amount: number, i = 0) => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0 + i * 天), currency: "CNY", amount, userId: 销售.id } })).id;
const 确认 = async (id: string) => expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true });
const 冲 = async () => {
  const [们, 行] = [await 段们(), await prisma.entPaymentAlloc.findMany({ where: { projectId: 项目id } })];
  return 们.map((s) => 行.filter((a) => a.stageId === s.id).reduce((n, a) => n + a.amount, 0));
};

const 变老单 = () => prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
/** 开通后生效过一次补充协议 = 启用后有 200 */
const 加补充 = async () => {
  await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", newAmount: 200, newCurrency: "CNY", reason: "客户加量", byUserId: 销售.id } });
  await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1200 } });
};

const 记款 = async (amount: number, part: string | null, i = 0) => {
  const id = await 到账(amount, i);
  if (part) await prisma.entProjectPayment.update({ where: { id }, data: { part } });
  await 确认(id);
  return id;
};

const 单们 = () => prisma.entRefund.findMany({ where: { projectId: 项目id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const 单 = async () => (await 单们())[0];
const 撤回款 = (id: string) => 以(管, () => 撤销回款确认(管, id, "录错了", new Date(T0)));
const 确退 = async (id: string, u: 人 = 财务) => 以(u, () => 确认退款(id));
const 作废 = async (id: string, u: 人 = 财务) => 以(u, () => 作废退款单(id, "不退了"));
const 撤退 = async (id: string, u: 人 = 管) => 以(u, () => 撤销退款确认(id, "记错了"));
const 退 = () => 以(财务, () => 退多收(财务, 项目id, "CNY", new Date(T0)));
const 看 = async () => (await 以(财务, () => 付款情况(财务, 项目id)))!.按币[0];
const 通知数 = () => prisma.entNotice.count({ where: { userId: 财务.id, dedupeKey: { startsWith: "refund-void:" } } });
const 日志数 = (action: string) => prisma.auditLog.count({ where: { entityId: 项目id, action } });

/** 老单启用后加了 200（应收 200），新加的钱按给的几笔到账 */
const 备 = async (...款们: number[]) => {
  await 变老单();
  expect(await 存([{ name: "原款", amount: 1000 }])).toEqual({ ok: true });
  await 加补充(); await 以(销售, () => 调平付款阶段(销售, 项目id));
  const ids: string[] = [];
  for (const [i, n] of 款们.entries()) ids.push(await 记款(n, "新加的", i));
  return ids;
};

const 多合同 = async () => { await 写能力开关(能力表.多合同, true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
const 改项目 = (data: object) => prisma.project.update({ where: { id: 项目id }, data });
const 合同额 = async (n: number) => { await 改项目({ contractAmount: n }); await 以(销售, () => 调平付款阶段(销售, 项目id)); };
const 结 = async (amount: number, currency = "CNY") => { await 改项目({ settleStatus: "已确认", settleAmount: amount, settleCurrency: currency }); await 以(销售, () => 调平付款阶段(销售, 项目id)); };
const 汇 = () => prisma.entProjectFx.create({ data: { projectId: 项目id, currency: "USD", rate: 7, day: 日(0) } });
const 美 = async (amount: number, fxRate: number, part: string | null = null, i = 1) => {
  const id = (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0 + i * 天), currency: "USD", amount, fxRate, part, userId: 销售.id } })).id;
  await 确认(id);
  return id;
};
const 情 = async () => (await 以(财务, () => 付款情况(财务, 项目id)))!;
const 币 = async (c: string) => (await 情()).按币.find((b) => b.币种 === c);
const 退币 = (c: string) => 以(财务, () => 退多收(财务, 项目id, c, new Date(T0)));
const 待退 = async () => (await 单们()).filter((r) => r.status === "待确认").map((r) => [r.amount, r.currency]);
/** 走产品入口结算（订单阶段才认） */
const 走结算 = async (n: number) => {
  await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 销售.id, at: new Date(T0), fromPhase: "商机", toPhase: "订单", toNode: "生产备货" } });
  await 改项目({ phase: "订单", node: "生产备货" });
  忘掉企业版范围();
  expect(await 以(财务, () => 填结算(财务, 项目id, { 结算金额: n, 币种: "CNY" }, new Date(T0)))).toMatchObject({ ok: true });
  expect(await 以(财务, () => 确认结算(财务, 项目id, { 结算金额: n, 币种: "CNY", 底价: null }, new Date(T0 + 1)))).toMatchObject({ ok: true });
};

describe("新单、老单原来的那份多收也列出来、能退", () => {
  it("新单 100 收 90，改成 80：多收 10，点退得待退 10；不能转抵", async () => {
    await 改项目({ contractAmount: 100 });
    await 记款(90, null);
    await 合同额(80);
    expect((await 看()).多收).toMatchObject({ 金额: 10, 话: 阶段话.多收 });
    expect(await 以(财务, () => 转抵多收(财务, 项目id, "CNY", new Date(T0)))).toEqual({ ok: false, error: 阶段话.只能退 });
    expect(await 退()).toEqual({ ok: true });
    expect(await 待退()).toEqual([[10, "CNY"]]);
    expect((await 看()).多收).toBeNull();
    expect(await 确退((await 单()).id)).toMatchObject({ ok: true });
    expect((await 看()).已收).toBe(80);
  });
  it("老单原来的 1000 收齐，结算 900：多收 100", async () => {
    await 变老单();
    await 记款(1000, "原来的");
    await 结(900);
    expect((await 看()).多收).toMatchObject({ 金额: 100 });
    expect(await 退()).toEqual({ ok: true });
    expect(await 待退()).toEqual([[100, "CNY"]]);
    expect(await 确退((await 单()).id)).toMatchObject({ ok: true });
  });
  it("老单加过 200、两份都收齐 1200，结算 1100：多收 100", async () => {
    await 变老单();
    await 记款(1000, "原来的");
    await 加补充();
    await 记款(200, "新加的", 1);
    await 结(1100);
    expect((await 看()).多收).toMatchObject({ 金额: 100 });
    expect(await 退()).toEqual({ ok: true });
    expect(await 待退()).toEqual([[100, "CNY"]]);
    expect(await 确退((await 单()).id)).toMatchObject({ ok: true });
  });
  it("老单原来的收 30 后取消（财务核过）：待退 30", async () => {
    await 变老单();
    await 记款(30, "原来的");
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, cancelStatus: "已核" } });
    expect((await 看()).多收).toMatchObject({ 金额: 30 });
    expect(await 退()).toEqual({ ok: true });
    expect(await 确退((await 单()).id)).toMatchObject({ ok: true });
  });
  it("老单原来的和新加的各冲各的：原来的多收不去抵新加的欠款", async () => {
    await 变老单();
    await 记款(1000, "原来的");
    await 加补充();
    await 改项目({ contractAmount: 1100 });
    expect((await 看()).多收).toMatchObject({ 金额: 100 });
  });
  it("两种币的合同、客户拿人民币一起付：美元那份还没顶完不算多收", async () => {
    await 多合同();
    await 汇();
    for (const [kind, amount, currency] of [["主合同", 1000, "CNY"], ["补充协议", 10, "USD"]] as const) await prisma.entProjectContract.create({ data: { projectId: 项目id, kind, amount, currency } });
    await 记款(1070, null);
    expect((await 看()).多收).toBeNull();
  });
});

describe("换币种结算以后款齐不自动判", () => {
  const 段 = () => 存([{ name: "首款", amount: 300, beforeShip: true }, { name: "尾款", amount: 700 }]);
  it("人民币单一分没收，结算成 150 美元：款齐回空，摆结算币种应收和已收", async () => {
    expect(await 段()).toEqual({ ok: true });
    await 结(150, "USD");
    const x = await 情();
    expect(x.款齐).toBeNull();
    expect(x.按币.map((b) => b.发货前)).toEqual(x.按币.map(() => null));
    expect(x.不自动判).toEqual({ 话: "已按 美元 结算，发货前该收的请财务看着点", 结算币种: "USD", 应收: 150, 已收: [], 历史已收: null });
  });
  it("老单加过钱、一分没收，结算到比加的还少（发货前那段归 0）：整单不判齐", async () => {
    await 变老单();
    expect(await 段()).toEqual({ ok: true });
    await 加补充(); await 以(销售, () => 调平付款阶段(销售, 项目id));
    await 结(150);
    expect((await 情()).款齐).toBeNull();
    // 发货放行用同一个整单结论，不自己按各币种再合一遍
    expect(await 以(财务, () => 放行摆数(财务, 项目id))).toMatchObject({ 款齐: null, 不自动判: expect.stringContaining("款") });
    await 记款(150, "新加的");
    expect((await 情()).款齐).toBe(true);
  });
  it("老单原来的人民币收过 1000，按美元结算：单列历史已收", async () => {
    await 变老单();
    await 记款(1000, "原来的");
    await 结(150, "USD");
    const x = await 情();
    expect(x.款齐).toBeNull();
    expect(x.不自动判).toMatchObject({ 应收: 150, 已收: [{ 币种: "CNY", 金额: 1000 }], 历史已收: "历史已收 1,000 元（人民币）" });
  });
  it("没换币种照样判；撤掉结算回到自动判", async () => {
    expect(await 段()).toEqual({ ok: true });
    expect(await 情()).toMatchObject({ 款齐: false, 不自动判: null });
    await 记款(300, null);
    expect((await 情()).款齐).toBe(true);
    await 结(150, "USD");
    await 改项目({ settleStatus: null, settleAmount: null, settleCurrency: null });
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect(await 情()).toMatchObject({ 款齐: true, 不自动判: null });
  });
});

describe("结算后别的币种折过来超过结算金额", () => {
  it("结算 7000 元、收 1000 美元按 7.2 到账：只多 200 元，只能退 27.77 美元", async () => {
    await 改项目({ contractAmount: 7000 });
    await 汇();
    await 美(1000, 7.2);
    await 结(7000);
    expect((await 币("USD"))!.多收).toEqual({ 金额: 27.77, 话: 阶段话.多收, 折算: { 币种: "CNY", 金额: 200 } });
    expect(await 单们()).toEqual([]);
    expect(await 退币("USD")).toEqual({ ok: true });
    expect(await 待退()).toEqual([[27.77, "USD"]]);
    expect((await 币("USD"))!.多收).toBeNull();
    expect(await 确退((await 单()).id)).toMatchObject({ ok: true });
  });
  it("撤销一笔无关回款不作废盖得住的美元退款单（老单 1000 元加 10 美元、结算 1070 元）", async () => {
    await 多合同();
    await 汇();
    await 变老单();
    for (const [kind, amount, currency] of [["主合同", 1000, "CNY"], ["补充协议", 10, "USD"]] as const) await prisma.entProjectContract.create({ data: { projectId: 项目id, kind, amount, currency } });
    await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", newAmount: 10, newCurrency: "USD", reason: "客户加量", byUserId: 销售.id } });
    const 原 = await 记款(100, "原来的");
    await 美(15, 7, "新加的");
    expect(await 退币("USD")).toEqual({ ok: true });
    expect(await 待退()).toEqual([[5, "USD"]]);
    await 结(1070);
    expect(await 撤回款(原)).toMatchObject({ ok: true });
    expect(await 待退()).toEqual([[5, "USD"]]);
    expect(await 通知数()).toBe(0);
    expect(await 确退((await 单()).id)).toMatchObject({ ok: true });
  });
});

describe("结算确认时，之前登记的别币种待退单", () => {
  const 备 = async () => {
    await 改项目({ contractAmount: 7000 });
    await 汇();
    await 记款(7000, null);
    await 美(1000, 7.2);
    expect(await 退币("USD")).toEqual({ ok: true });
    expect(await 待退()).toEqual([[1000, "USD"]]);
  };
  it("还盖得住：留着、照旧能确认", async () => {
    await 备();
    await 走结算(7000);
    expect(await 待退()).toEqual([[1000, "USD"]]);
    expect(await 通知数()).toBe(0);
    expect(await 确退((await 单()).id)).toMatchObject({ ok: true });
  });
  it("盖不住：作废、通知财务只写单号", async () => {
    await 备();
    const id = (await 单()).id;
    await 走结算(14000);
    expect(await 单()).toMatchObject({ status: "已撤回", returnReason: 退款话.结算不够盖 });
    const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: 财务.id, dedupeKey: { startsWith: "refund-void:" } } });
    expect(n.body).toContain(id);
    expect(n.title + n.body).toMatch(/结算确认/);
    expect(n.title + n.body).not.toMatch(/编造/);
  });
});

describe("顺手两处", () => {
  it("撤销结算后阶段比例一起回来；调过的时候不显示比例", async () => {
    expect(await 存([{ name: "首", percent: 30 }, { name: "尾", percent: 70 }])).toEqual({ ok: true });
    await 结(900);
    expect((await 情()).段们.map((s) => [s.amount, s.percent])).toEqual([[300, null], [600, null]]);
    // 调过以后只改个名字，比例不能丢
    const 现 = await 段们();
    expect(await 存(现.map((s) => ({ id: s.id, name: s.name + "款", amount: s.amount })))).toEqual({ ok: true });
    await 改项目({ settleStatus: null, settleAmount: null });
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect((await 情()).段们.map((s) => [s.amount, s.percent])).toEqual([[300, 30], [700, 70]]);
  });
  it("总开关关着：撤销回款确认不动转抵列", async () => {
    const id = await 记款(100, null);
    await prisma.entProjectPayment.update({ where: { id }, data: { offsetAmount: 40 } });
    await 开(undefined);
    expect(await 撤回款(id)).toMatchObject({ ok: true });
    expect((await prisma.entProjectPayment.findUniqueOrThrow({ where: { id } })).offsetAmount).toBe(40);
  });
});

describe("没结算时收了别的币种：超过欠款的部分列多收", () => {
  beforeEach(汇);
  it("人民币单 1000 收 387.7 美元（按 7 折 2713.9）：多 244.84 美元，能退", async () => {
    await 美(387.7, 7);
    expect((await 币("USD"))!.多收).toEqual({ 金额: 244.84, 话: 阶段话.多收 });
    expect(await 退币("USD")).toEqual({ ok: true });
    expect(await 待退()).toEqual([[244.84, "USD"]]);
    expect((await 币("USD"))!.多收).toBeNull();
    expect(await 确退((await 单()).id)).toMatchObject({ ok: true });
  });
  it("只收 100 美元、还顶不完人民币欠款：不算多收", async () => {
    await 美(100, 7);
    expect((await 币("USD"))!.多收).toBeNull();
  });
});

describe("老单结算额大于原额：各段合计等于应收", () => {
  const 备段 = async () => { await 变老单(); expect(await 存([{ name: "首", amount: 300 }, { name: "尾", amount: 700 }])).toEqual({ ok: true }); };
  it("原来收齐 1000，结算 1300：多出的 300 加成一段，后收的 300 冲进去、不算多收", async () => {
    await 备段();
    await 记款(1000, null);
    await 结(1300);
    expect(await 金额()).toEqual([300, 700, 300]);
    expect((await 看()).多收).toBeNull();
    await 记款(300, null, 1);
    expect(await 冲()).toEqual([300, 700, 300]);
    expect((await 看()).多收).toBeNull();
  });
  it("结算前按原来的钱已经收了 1300：各段收满，没有多收", async () => {
    await 备段();
    await 记款(1300, null);
    await 结(1300);
    expect(await 冲()).toEqual([300, 700, 300]);
    expect((await 看()).多收).toBeNull();
  });
});

describe("撤销结算完整恢复原样", () => {
  const 样 = async () => ({
    段: (await 段们()).map((s) => [s.name, s.amount, s.percent, s.currency, s.part]),
    冲: (await prisma.entPaymentAlloc.findMany({ where: { projectId: 项目id }, orderBy: [{ stageId: "asc" }, { paymentId: "asc" }] })).map((a) => [a.stageId, a.paymentId, a.amount, a.manual]),
  });
  const 撤结 = async () => { await 改项目({ settleStatus: null, settleAmount: null, settleCurrency: null }); await 以(销售, () => 调平付款阶段(销售, 项目id)); };
  it.each([["CNY", 1300], ["USD", 150]])("结算 %s %i 开的追加款，撤销后不留 0 元段、冲抵回原样", async (币种, 数) => {
    expect(await 存([{ name: "首", percent: 30 }, { name: "尾", percent: 70 }])).toEqual({ ok: true });
    await 记款(1000, null);
    const 前 = await 样();
    await 结(数, 币种);
    expect((await 段们()).length).toBe(3);
    await 撤结();
    expect(await 样()).toEqual(前);
  });
});

/** 走产品入口撤销结算（确认时刻是 走结算 里的 T0 + 1） */
const 走撤结 = async () => {
  const r = await 以(管, () => 撤销确认结算(管, 项目id, "结错了", T0 + 1, new Date(T0 + 2)));
  expect(r).toMatchObject({ ok: true });
  return r as { ok: true; 付款阶段说明?: string };
};
const 全样 = async () => ({
  段: (await 段们()).map((s) => [s.name, s.amount, s.percent, s.currency, s.part, s.beforeShip]),
  冲: (await prisma.entPaymentAlloc.findMany({ where: { projectId: 项目id }, orderBy: [{ stageId: "asc" }, { paymentId: "asc" }] })).map((a) => [a.stageId, a.paymentId, a.amount, a.manual]),
});
const 两段都先收 = () => 存([{ name: "首", amount: 300, beforeShip: true }, { name: "尾", amount: 700, beforeShip: true }]);

describe("撤销结算按结算前的快照写回（合同加过钱的单）", () => {
  it("例甲：先加 200 再收 1000，结算 1100 再撤销：还是 300 / 900、还差 200、不齐", async () => {
    expect(await 两段都先收()).toEqual({ ok: true });
    await 合同额(1200);
    await 记款(1000, null);
    const 前 = await 全样();
    await 走结算(1100);
    expect((await 走撤结()).付款阶段说明).toBeUndefined();
    expect(await 全样()).toEqual(前);
    expect(await 金额()).toEqual([300, 900]);
    expect((await 看()).发货前).toEqual({ 应收: 1200, 已收: 1000, 还差: 200, 款齐: false });
  });
  it("例乙：收 1000 后加 200 又收 50，结算 1300 再撤销：还是三段", async () => {
    expect(await 两段都先收()).toEqual({ ok: true });
    await 记款(1000, null);
    await 合同额(1200);
    await 记款(50, null, 1);
    const 前 = await 全样();
    expect(前.段.map((x) => x[1])).toEqual([300, 700, 200]);
    await 走结算(1300);
    await 走撤结();
    expect(await 全样()).toEqual(前);
  });
  it("例丙：加 100 美元收齐、再加 50 美元，结算 2050 元再撤销：两段美元还是 100 / 50", async () => {
    await 多合同();
    await 汇();
    await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 1000, currency: "CNY", createdAt: new Date(T0) } });
    expect(await 两段都先收()).toEqual({ ok: true });
    const 加美 = async (amount: number) => { await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "补充协议", amount, currency: "USD", createdAt: new Date(T0) } }); await 以(销售, () => 调平付款阶段(销售, 项目id)); };
    await 加美(100);
    await 记款(1000, null);
    await 美(100, 7);
    await 加美(50);
    const 前 = await 全样();
    expect(前.段.filter((x) => x[3] === "USD").map((x) => x[1])).toEqual([100, 50]);
    await 走结算(2050);
    await 走撤结();
    expect(await 全样()).toEqual(前);
  });
  it("结算后又到账：段照快照写回，钱按现在的重新冲；手改的冲法留着", async () => {
    expect(await 两段都先收()).toEqual({ ok: true });
    await 合同额(1200);
    const id = await 记款(100, null);
    const 段 = await 段们();
    expect(await 以(财务, () => 改冲抵(财务, id, [{ stageId: 段[1].id, amount: 100 }]))).toEqual({ ok: true });
    await 走结算(1100);
    await 记款(200, null, 1);
    await 走撤结();
    expect(await 金额()).toEqual([300, 900]);
    expect(await 冲()).toEqual([200, 100]);
  });
  it("结算后改过付款阶段：不写回快照，按现在的数重算，返回里说明", async () => {
    expect(await 两段都先收()).toEqual({ ok: true });
    await 走结算(900);
    const 现 = await 段们();
    expect(await 存([{ id: 现[0].id, name: "首", amount: 500 }, { id: 现[1].id, name: "尾", amount: 400 }])).toEqual({ ok: true });
    expect((await 走撤结()).付款阶段说明).toBe(阶段话.撤结重算);
    expect(await 金额()).toEqual([500, 500]);
  });
  it("结算后合同金额变过：同样重算并说明", async () => {
    expect(await 两段都先收()).toEqual({ ok: true });
    await 走结算(900);
    await 改项目({ contractAmount: 1400 });
    expect((await 走撤结()).付款阶段说明).toBe(阶段话.撤结重算);
    expect((await 金额()).reduce((n, x) => n! + x!, 0)).toBe(1400);
  });
});

describe("撤销结算恢复因它作废的退款单", () => {
  /** 100 元的单收 90，改成 80，登记退 10；结算 95 把单盖没了 */
  const 备退 = async () => {
    await 改项目({ contractAmount: 100 });
    const id = await 记款(90, null);
    await 合同额(80);
    expect(await 退()).toEqual({ ok: true });
    await 走结算(95);
    expect(await 单()).toMatchObject({ status: "已撤回", returnReason: 退款话.结算不够盖 });
    return id;
  };
  it("盖得住：恢复成待确认", async () => {
    await 备退();
    const 键 = `refund-new:${(await 单()).id}`;
    await 种消息(财务.id, 键);
    await prisma.entNotice.updateMany({ where: { dedupeKey: 键 }, data: { readAt: new Date(T0) } });
    await 走撤结();
    expect(await 单()).toMatchObject({ status: "待确认", returnReason: null, amount: 10 });
    expect(await 读了(键)).toEqual([false]); // 单又要办了：那条退款消息恢复未读
  });
  it("盖不住（合同改回去了）：留着作废、通知财务只写单号", async () => {
    await 备退();
    const id = (await 单()).id, 前通知 = await 通知数();
    const 键 = `refund-new:${id}`;
    await 种消息(财务.id, 键);
    await prisma.entNotice.updateMany({ where: { dedupeKey: 键 }, data: { readAt: new Date(T0) } });
    await 改项目({ contractAmount: 100 });
    await 走撤结();
    expect((await 单()).status).toBe("已撤回");
    expect(await 读了(键)).toEqual([true]); // 单没回来：不动
    expect(await 通知数()).toBe(前通知 + 1);
    const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: 财务.id, body: { contains: "撤销结算" } } });
    expect(n.body).toContain(id);
    expect(n.title + n.body).not.toMatch(/编造/);
  });
  it("人手作废的不恢复", async () => {
    await 改项目({ contractAmount: 100 });
    await 记款(90, null);
    await 合同额(80);
    expect(await 退()).toEqual({ ok: true });
    expect(await 作废((await 单()).id)).toMatchObject({ ok: true });
    await 走结算(95);
    await 走撤结();
    expect(await 单()).toMatchObject({ status: "已撤回", returnReason: "不退了" });
  });
});

describe("复审其余几条", () => {
  it("老单新加的那份收别的币种：折人民币刚好够就不算多收", async () => {
    await 汇();
    await 变老单();
    expect(await 存([{ name: "原款", amount: 1000 }])).toEqual({ ok: true });
    await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", newAmount: 700, newCurrency: "CNY", reason: "编", byUserId: 销售.id } });
    await 改项目({ contractAmount: 1700 });
    await 美(100, 7, "新加的");
    expect((await 币("USD"))!.多收).toBeNull();
  });
  it("老单原来那份有应收没录阶段：新加的收齐了整单仍判不了；没收齐照旧不齐", async () => {
    await 变老单();
    await 加补充();
    expect(await 存([{ name: "加量款", amount: 200, beforeShip: true }])).toEqual({ ok: true });
    expect((await 情()).款齐).toBe(false);
    await 记款(200, "新加的");
    expect((await 情()).款齐).toBeNull();
  });
  it("老单加过美元、结算 2000 元比原来多：各段合计等于应收，原来的那份 1300", async () => {
    await 多合同();
    await 汇();
    await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 1000, currency: "CNY" } });
    await 变老单();
    expect(await 存([{ name: "原款", amount: 1000 }])).toEqual({ ok: true });
    await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "补充协议", amount: 100, currency: "USD" } });
    await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", newAmount: 100, newCurrency: "USD", reason: "编", byUserId: 销售.id } });
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    await 结(2000);
    const 和 = async (part: string | null) => (await 段们()).filter((s) => s.part === part).reduce((n, s) => n + s.amount!, 0);
    expect([await 和(null), await 和("新加的")]).toEqual([1300, 700]);
  });
  it("缺的是到账日汇率：提示缺到账日汇率", async () => {
    await 汇();
    await 记款(100, null);
    const id = (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0 + 天), currency: "USD", amount: 10, userId: 销售.id } })).id;
    await 确认(id);
    await 结(50);
    expect((await 情()).提示).toBe(阶段话.缺到账汇率("USD"));
  });
});

describe("整单款齐：判 true 前统一两道", () => {
  const 首 = (n: number, beforeShip = false) => ({ name: "首款", amount: n, beforeShip });
  const 尾 = (n: number, beforeShip = false) => ({ name: "尾款", amount: n, beforeShip });
  const 摆 = async () => (await 以(财务, () => 放行摆数(财务, 项目id)))!;
  const 加美元合同 = async (建于 = T0) => {
    await 多合同();
    await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 1000, currency: "CNY", createdAt: new Date(建于) } });
    await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "补充协议", amount: 500, currency: "USD", createdAt: new Date(建于) } });
  };
  it("一段都没勾「发货前要收」：一分没收、收一部分都要财务确认，整单收够才判齐", async () => {
    expect(await 存([首(300), 尾(700)])).toEqual({ ok: true });
    expect((await 情()).款齐).toBeNull();
    expect((await 摆()).不自动判).toContain("整单还没收够");
    await 记款(300, null);
    expect((await 情()).款齐).toBeNull();
    await 记款(700, null, 1);
    expect((await 情()).款齐).toBe(true);
  });
  it("结算后又改了阶段、发货前那段填 0：没收钱仍判不了", async () => {
    expect(await 存([首(300), { name: "发货款", amount: 700, beforeShip: true }])).toEqual({ ok: true });
    await 结(200);
    expect(await 存([{ name: "首款", amount: 150 }, { name: "新增", amount: 50 }, { name: "发货款", amount: 0, beforeShip: true }])).toEqual({ ok: true });
    expect((await 情()).款齐).toBeNull();
  });
  it("新单有个币种没录付款阶段：发货前收齐了也判不了", async () => {
    expect(await 存([首(300, true), 尾(700)])).toEqual({ ok: true });
    await 记款(300, null);
    expect((await 情()).款齐).toBe(true);
    await 加美元合同();
    expect((await 情()).款齐).toBeNull();
    expect((await 摆()).不自动判).toContain("美元还没有付款阶段");
  });
  it("老单有个币种没录付款阶段：收了发货前那段也判不了", async () => {
    await 汇();
    await 加美元合同(T0 - 2 * 天);
    await 变老单();
    expect(await 存([首(300, true), 尾(700)])).toEqual({ ok: true });
    await 记款(300, null);
    expect((await 情()).款齐).toBeNull();
  });
  it("改合同系统加的别币种追加款：不影响款齐，返回里带还欠多少", async () => {
    expect(await 存([首(300, true), 尾(700)])).toEqual({ ok: true });
    await 记款(300, null);
    await 加美元合同();
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    const x = await 情();
    expect(x.款齐).toBe(true);
    expect(x.追加款欠).toEqual([{ 币种: "USD", 金额: 500, 话: "改合同加的款还欠 500 美元，不算发货前要收的" }]);
    expect((await 摆()).追加款欠).toEqual(x.追加款欠);
    await 美(200, 7);
    expect((await 情()).追加款欠).toMatchObject([{ 金额: 300 }]);
    await 美(300, 7, null, 2);
    expect((await 情()).追加款欠).toEqual([]);
  });
});

describe("撤销结算时结算期间登记的退款单", () => {
  it("盖不住的作废、通知财务只写单号", async () => {
    await 改项目({ contractAmount: 100 });
    await 记款(90, null);
    await 走结算(50);
    expect(await 退()).toEqual({ ok: true });
    const id = (await 单()).id;
    await 走撤结();
    expect(await 单()).toMatchObject({ status: "已撤回", returnReason: 退款话.撤结不够盖 });
    const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: 财务.id, body: { contains: "撤销结算" } } });
    expect(n.body).toContain(id);
    expect(n.title + n.body).not.toMatch(/编造/);
  });
});

describe("付款阶段没录全", () => {
  it("改了合同、各段没跟上：发货前收齐了也判不了，补齐后照常", async () => {
    expect(await 存([{ name: "首款", amount: 300, beforeShip: true }, { name: "尾款", amount: 700 }])).toEqual({ ok: true });
    await 记款(300, null);
    expect((await 情()).款齐).toBe(true);
    await 改项目({ contractAmount: 1200 }); // 不调平 = 调平出错只记了日志
    expect((await 情()).款齐).toBeNull();
    expect((await 以(财务, () => 放行摆数(财务, 项目id)))!.不自动判).toBe("有应收没录进付款阶段");
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect((await 情()).款齐).toBe(true);
  });
  it("老单原来那份只补录了一部分：新加的收齐也判不了", async () => {
    await 变老单();
    await 加补充();
    expect(await 存([{ name: "加量款", amount: 200, beforeShip: true }])).toEqual({ ok: true });
    await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 9, name: "原款", amount: 600, baseAmount: 600, currency: "CNY", createdById: 销售.id } });
    await 记款(200, "新加的");
    expect((await 情()).款齐).toBeNull();
  });
});

// ---------------------------------------------------------------- 减款只收合同里已有的币种、存定额（T-1112 换做法）

const 混话 = "这一单减款用了别的币种，先改成合同币种";
const 插合同 = (amount: number, currency = "CNY", kind = "补充协议") => prisma.entProjectContract.create({ data: { projectId: 项目id, kind, amount, currency, createdAt: new Date(T0) } });
const 建 = async (amount: number, currency = "CNY", kind = "补充协议") => { const r = await 以(销售, () => 建合同(销售, 项目id, { kind, amount, currency })); expect(r).toMatchObject({ ok: true }); };
const 设率 = async (currency: string, rate: number) => {
  await prisma.entProjectFx.upsert({ where: { projectId_currency: { projectId: 项目id, currency } }, create: { projectId: 项目id, currency, rate, day: 日(0) }, update: { rate } });
  await 以(销售, () => 调平付款阶段(销售, 项目id));
};
/** 这一单的汇率差（分）：和页面同一份数算 */
const 汇率差 = async () => {
  const 钱 = await 读钱(prisma as never, 项目id, false);
  return 算一份({ 应收: 钱.应收!.行们, 到账们: 钱.到账们, 退款们: 钱.退款们, 赢单汇率: 钱.赢单汇率 }).人民币!.汇率差;
};

describe("减款存成定额：汇率以后怎么变都不动它", () => {
  it("1000 元、段 300 + 700，减 560 元：段当场 300 + 140，付 440 款齐；录、改美元汇率各数不变；加回段回到原样", async () => {
    await 多合同();
    await 建(1000, "CNY", "主合同");
    expect(await 存([{ name: "首款", amount: 300, beforeShip: true }, { name: "发货款", amount: 700, beforeShip: true }])).toEqual({ ok: true });
    await 建(-560);
    expect(await 金额()).toEqual([300, 140]);
    await 记款(440, null);
    const 数 = async () => { const x = await 情(); return [await 金额(), x.款齐, x.按币.map((b) => [b.币种, b.合同总额, b.发货前?.还差, b.多收])]; };
    const 前 = await 数();
    expect(前).toEqual([[300, 140], true, [["CNY", 440, 0, null]]]);
    for (const r of [7, 5]) { await 设率("USD", r); expect(await 数()).toEqual(前); }
    await 建(560);
    expect(await 金额()).toEqual([300, 700]);
  });
  const 备美 = async () => {
    await 多合同();
    await 设率("USD", 7);
    await 建(1000, "USD", "主合同");
    await 建(-100, "USD");
    expect(await 存([{ name: "货款", amount: 900, currency: "USD", beforeShip: true }])).toEqual({ ok: true });
  };
  it("1000 美元减 100 美元，到账 7.3 收 900：款齐、没有多收、退不了，汇率差 -270 元", async () => {
    await 备美();
    await 美(450, 7.3);
    await 美(450, 7.3, null, 2);
    expect((await 情()).款齐).toBe(true);
    expect((await 币("USD"))!.多收).toBeNull();
    expect(await 退币("USD")).toEqual({ ok: false, error: 阶段话.没多收 });
    expect(await 汇率差()).toBe(-270_00);
  });
  it("同上，到账 6.7 收 940：多收 40 美元", async () => {
    await 备美();
    await 美(940, 6.7);
    expect((await 币("USD"))!.多收).toMatchObject({ 金额: 40 });
  });
  it("旧单已经混着的：不判款齐、不列多收、不让存阶段；改合同号照常；改成合同币种后恢复", async () => {
    await 多合同();
    await 设率("USD", 7);
    await 插合同(1000, "CNY", "主合同");
    const 减 = await 插合同(-80, "USD");
    await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 1, name: "首款", amount: 440, baseAmount: 440, currency: "CNY", beforeShip: true, createdById: 销售.id } });
    await 记款(500, null);
    const x = await 情();
    expect([x.款齐, x.提示, x.按币.map((b) => b.多收)]).toEqual([null, 混话, [null]]);
    expect(await 存([{ name: "首款", amount: 440, beforeShip: true }])).toEqual({ ok: false, error: 混话 });
    expect(await 退币("CNY")).toEqual({ ok: false, error: 阶段话.没多收 });
    const 改 = (v: object) => 以(销售, () => 改合同(销售, 减.id, { kind: "补充协议", amount: -80, currency: "USD", ...v }));
    expect(await 改({ contractNo: "HT-9" })).toMatchObject({ ok: true });
    expect((await 情()).款齐).toBeNull();
    expect(await 改({ amount: -560, currency: "CNY" })).toMatchObject({ ok: true });
    const y = await 情();
    expect([y.款齐, y.提示, (await 币("CNY"))!.多收?.金额]).toEqual([true, null, 60]);
  });

  /** 老单加过 100 美元、按人民币结算 2000 元，美元赢单汇率还缺着 */
  const 备缺 = async () => {
    await 多合同();
    await 写能力开关("payment-fx", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    await 插合同(1000, "CNY", "主合同");
    await 变老单();
    expect(await 存([{ name: "原款", amount: 1000 }])).toEqual({ ok: true });
    await 插合同(100, "USD");
    await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", newAmount: 100, newCurrency: "USD", reason: "编", byUserId: 销售.id } });
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    await 结(2000);
  };
  const 新加合计 = async () => (await 段们()).filter((s) => s.part === "新加的" && s.currency === "CNY").reduce((n, s) => n + s.amount!, 0);
  it("录上赢单汇率后付款阶段自己调平，不用手工再存", async () => {
    await 备缺();
    expect(await 新加合计()).toBe(0);
    expect(await 以(财务, () => 录赢单汇率(财务, 项目id, "USD", 7, new Date(T0), { 原因: "编", 确认差大: true }))).toMatchObject({ ok: true });
    expect(await 新加合计()).toBe(700);
  });
  it("重取到赢单汇率后同样调平", async () => {
    await 备缺();
    // 进订单记在开通之前：记在之后这一单就变成新单了
    await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 销售.id, at: new Date(T0 - 2 * 天), fromPhase: "商机", toPhase: "订单", toNode: "生产备货" } });
    expect(await 新加合计()).toBe(0);
    const 源 = (async () => new Response(JSON.stringify({ head: { rep_code: "200" }, data: { searchlist: ["USD/CNY"] }, records: [{ date: 日(-2), values: ["7"] }] }), { status: 200 })) as unknown as typeof fetch;
    expect(await 以(财务, () => 重取赢单汇率(财务, 项目id, { now: () => new Date(T0 + 天), fetchImpl: 源, cache: undefined }))).toMatchObject({ ok: true, 取到: true });
    expect(await 新加合计()).toBe(700);
  });
});
