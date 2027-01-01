/**
 * T-1056 财务第一趟第 1 单：首款 / 结清两道拦可切成只提醒、几种单直接放过、项目页挂载点。
 * 总开关 finance-board 关着：新表一次不查，返回和以前逐字一样。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { createElement } from "react";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); }, useRouter: () => ({ push() {}, refresh() {} }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/invoicing" }));
// 登录的人直接换掉 requireUser / getCurrentUser。不桩 next/headers：以谁的身份 之外的读写按「无请求」不限定，用例自己查库才看得到
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/biz-core/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/biz-core/permissions";
import { 默认组织规则, type 组织规则 } from "@/lib/project-core/org-rules";
import { 按必填推进, 改节点, 勾交付, 读必填数据 } from "@/lib/project/db"; import { 记项目沟通 } from "@/lib/flows/project-follow";
import { 还差 } from "@/lib/biz-core/required";
import { 看板推进预检, 改项目节点 } from "@/app/(app)/projects/actions";
import { 存签约日期 } from "@/lib/project/sign-date-db";
import { 取新老单时刻, 两道拦老单 } from "@/packs/finance/lib/board/order-age-db";
import { 是老单 } from "@/packs/finance/lib/board/order-age";
import { 设首款结清拦法 } from "@/packs/finance/ui/settings/finance-gate-actions";
import { 没放行推进话 } from "@/packs/finance/lib/board/shipment-gate";
import { 读财务挂载 } from "@/packs/finance/ui/projects/id/finance/load";
import { FinanceSlots, 进程尾条 } from "@/packs/finance/ui/projects/id/finance/FinanceSlots";
import CardMissing from "@/packs/finance/ui/projects/id/finance/CardMissing";
import { 发货后才付 } from "@/lib/biz-core/gate-rules";
import { 两道拦怎么拦, 两道拦键, 设两道拦, 设低价办法, 设置页两道拦, 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 老单吗 } from "@/packs/finance/lib/board/stage-db";
import { 财务拦下 } from "@/packs/finance/lib/finance-required-db";
import FinanceGateMode from "@/packs/finance/ui/settings/seg/FinanceGateMode";
import { 做项目卡 } from "@/lib/agent/apply-project";
import { getBusiness } from "@/lib/business";
import type { SessionUser } from "@/lib/auth";
import InvoicingPage from "@/app/(app)/invoicing/page";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 客户: string;
const T0 = 1_900_000_000_000;
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
/** 清完要重新载入：开关是同步读进程缓存的，空缓存 = 全关 */
const 载 = async () => { 刷(); await 载入能力开关(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "finance-proof", "invoice-by-amount"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); await 载(); };
type 拦 = "照旧拦" | "提醒";
const 设 = async (首: 拦, 清: 拦) => { await 设两道拦("首款到账", 首); await 设两道拦("交付结清", 清); await 载(); };
const 提醒 = () => 设("提醒", "提醒");
const 推进规则: 组织规则 = { ...默认组织规则, 节点推进: { 开: true, 必填: { 首款到账: ["回款"], 生产备货: ["备货状态"] }, 生效于: null, 范围: "全部" } };
const 建 = (补: Record<string, unknown>) => prisma.project.create({ data: { name: "编造项目甲", customerId: 客户, ownerId: 销售.id, creatorId: 销售.id, amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY", ...补 } as never });
const 首款项目 = () => 建({ phase: "商机", node: "首款到账", signDate: new Date(T0) });
const 结清项目 = (补: Record<string, unknown> = {}) => 建({ phase: "订单", node: "尾款结算", balanceSettled: true, acceptancePassed: true, settleStatus: "待确认", settleAmount: 120000, settleCurrency: "CNY", ...补 });
const 记回款 = (projectId: string, 确认 = false) => prisma.entProjectPayment.create({ data: { projectId, paidAt: new Date(T0), currency: "CNY", amount: 120000, userId: 销售.id, ...(确认 ? { confirmedAt: new Date(T0), confirmedById: 财务.id } : {}) } });
const 推首款 = (id: string) => 以(销售, () => 改节点(销售, id, { phase: "订单", node: "生产备货", result: null }));
const 点结清 = (id: string) => 以(销售, () => 改节点(销售, id, { phase: "订单", node: "尾款结算", result: "交付结清" }));
// 进生产备货另发一条「请备货」（发货那单，ent-finance-shipment 管），这里只看财务的
const 财务通知 = () => prisma.entNotice.findMany({ where: { kind: "财务待办", NOT: { title: { contains: "请备货" } } }, select: { title: true, userId: true } });
const 挂 = async (id: string) => { const p = (await prisma.project.findUnique({ where: { id } }))!; return 以(销售, async () => 读财务挂载({ me: 销售 as unknown as SessionUser, 规则: 推进规则, org: await 权限组织(), p })); };

beforeEach(async () => {
  await resetDb(); 刷();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director"); 销售 = await 造人("s1", "测试销售甲", "SALES", "sales"); 财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting("orgRules", 推进规则);
  // 没设过的默认值是提醒、一律不能低于（E-1631）；本文件的底子明确存成另一种
  await 设两道拦("首款到账", "照旧拦"); await 设两道拦("交付结清", "照旧拦"); await 设低价办法("附同意可继续");
  客户 = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  await prisma.contact.create({ data: { customerId: 客户, name: "编造联系人一" } }); // 记沟通要有联系人，只有一位时默认带上
  刷(); 忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("财务卡的懒加载", () => {
  it("不走 next/dynamic（它按构建清单发预取，清单里缺文件就 404）", () => {
    for (const f of ["FinanceSlots", "PriceJump", "lazyCard"]) expect(readFileSync(`src/packs/finance/ui/projects/id/finance/${f}.tsx`, "utf8")).not.toMatch(/from "next\/dynamic"/);
  });
});

describe("卡不在的提示", () => {
  it("只挂在顶上那一处，发货、参考底价在不在照数据给", () => {
    const 出 = (位: "顶上" | "办理") => (FinanceSlots({ 位, projectId: "p1" }) as { props?: { children?: { type?: unknown; props?: unknown }[] } } | null)?.props?.children;
    expect(出("顶上")?.[0]).toMatchObject({ type: CardMissing, props: { projectId: "p1", 在: { 发货: false, 建议成交价: false } } });
    expect(出("办理")).toBeUndefined();
  });
});

describe("总开关关着 = 和以前一样", () => {
  it("新表里标了平台单、设置里选了只提醒，照旧拦；新表一次不查；下发的数据逐字一样；一点不多画", async () => {
    await 开(false); await 提醒();
    const p = await 首款项目(); await 记回款(p.id);
    await prisma.entProjectFinance.create({ data: { projectId: p.id, platformOrder: true, noDeposit: true, invoiceWish: "不要票" } });
    const 查1 = vi.spyOn(prisma.entProjectFinance, "findUnique"), 查2 = vi.spyOn(prisma.entPaymentStage, "findMany");
    expect(JSON.stringify(await 挂(p.id))).toBe(JSON.stringify({ 财务等待: { 步: "首款到账", 缺: ["首款回款财务确认"], 等谁: ["测试财务甲"] } }));
    const 平 = await 建({ phase: "订单", node: "生产备货" });
    expect(JSON.stringify(await 挂(平.id))).toBe("{}");
    expect("财务" in (await 读必填数据(prisma as never, p, 推进规则))).toBe(false);
    expect(查1).not.toHaveBeenCalled(); expect(查2).not.toHaveBeenCalled();
    expect(await 推首款(p.id)).toMatchObject({ ok: false });
    for (const 位 of ["顶上", "总览价", "单独价", "办理"] as const) expect(renderToStaticMarkup(createElement(FinanceSlots, { 位, projectId: p.id }))).toBe("");
    expect(renderToStaticMarkup(createElement(进程尾条, { p: { 必填: null, result: null }, 齐话: "齐" }))).toBe("");
  });
});

describe("开着、照旧拦", () => {
  it("普通单首款没确认、结清没齐都拦，页面字段和原来一样", async () => {
    await 开(true);
    const p = await 首款项目(); await 记回款(p.id);
    expect(await 推首款(p.id)).toMatchObject({ ok: false });
    expect((await 挂(p.id)).财务等待?.缺).toEqual(["首款回款财务确认"]);
    // 记过回款的单丢单要由财务核留下多少（T-1396）
    expect((await 挂(p.id)).财务板块).toEqual({ 丢单要核: true, 卡: { 建议成交价: expect.objectContaining({ 能看: true, 价: null }), 合同变更: expect.objectContaining({ 缺多合同: true, 可发起: false, 变更们: [] }), 开票申请: expect.objectContaining({ 意向: "还没定", 申请们: [] }), 合同补充: expect.objectContaining({ 能设无定金: true, 无定金: false }), 平台单: expect.objectContaining({ 平台单: false, 能标: true }), 付款阶段: expect.objectContaining({ 段们: [], 能改: true, 能冲: false, 能选多收: false }) } });
    expect(await 点结清((await 结清项目()).id)).toMatchObject({ ok: false });
  });
  it.each([["平台单", { platformOrder: true }], ["无定金", { noDeposit: true }]])("%s：一笔回款都没有也能过首款，必填里的回款也不要", async (_, 标) => {
    await 开(true);
    const p = await 首款项目();
    expect(还差(推进规则, await 读必填数据(prisma as never, p, 推进规则))).toEqual(["回款"]);
    await prisma.entProjectFinance.create({ data: { projectId: p.id, ...标 } });
    expect(await 以(销售, () => 看板推进预检(p.id, { phase: "订单", node: "生产备货" }))).toEqual({ ok: true, 还差: [] });
    expect(await 推首款(p.id)).toMatchObject({ ok: true });
    expect(await 财务通知()).toEqual([]);
  });
  it("合同写发货后付款：有效的段都从发货 / 验收起算才放过；有签约段、作废的段、只有质保金都不放", async () => {
    await 开(true);
    const p = await 首款项目();
    const 段 = (triggerEvent: string, 补 = {}) => prisma.entPaymentStage.create({ data: { projectId: p.id, name: "款", percent: 50, currency: "CNY", triggerEvent, ...补 } });
    await 段("发货", { voidedAt: new Date(T0) });
    expect(await 推首款(p.id)).toMatchObject({ ok: false });
    const 签 = await 段("签约"); await 段("发货"); await 段("验收");
    expect(await 推首款(p.id)).toMatchObject({ ok: false });
    await prisma.entPaymentStage.update({ where: { id: 签.id }, data: { voidedAt: new Date(T0) } });
    expect(await 推首款(p.id)).toMatchObject({ ok: true });
  });
  it("发货后付款要各段连质保金加起来是全款：只录一段 50%、金额不够、币种不同、没填全都照拦；比例或金额够了才放", async () => {
    await 开(true);
    const p = await 首款项目(); await 记回款(p.id);
    const 段 = await prisma.entPaymentStage.create({ data: { projectId: p.id, name: "款", percent: 50, currency: "CNY", triggerEvent: "发货" } });
    const 改 = (data: Record<string, unknown>) => prisma.entPaymentStage.update({ where: { id: 段.id }, data });
    expect(await 推首款(p.id)).toMatchObject({ ok: false });
    await 改({ percent: null }); expect(await 推首款(p.id)).toMatchObject({ ok: false });
    await 改({ amount: 60000 }); expect(await 推首款(p.id)).toMatchObject({ ok: false });
    await 改({ amount: 120000, currency: "USD" }); expect(await 推首款(p.id)).toMatchObject({ ok: false });
    await 改({ currency: "CNY" }); expect(await 推首款(p.id)).toMatchObject({ ok: true });
  });
  it("结算确认过的单，全款认结算金额：各段够结算金额才放，没确认仍认合同金额", async () => {
    await 开(true);
    const p = await 首款项目(); await 记回款(p.id);
    await prisma.entPaymentStage.create({ data: { projectId: p.id, name: "款", amount: 90000, currency: "CNY", triggerEvent: "发货" } });
    await prisma.project.update({ where: { id: p.id }, data: { settleStatus: "待确认", settleAmount: 90000, settleCurrency: "CNY" } });
    expect(await 推首款(p.id)).toMatchObject({ ok: false });
    await prisma.project.update({ where: { id: p.id }, data: { settleStatus: "已确认" } });
    expect(await 推首款(p.id)).toMatchObject({ ok: true });
  });
  it("够不够全款的判法", () => {
    const 段 = (percent: number | null, amount: number | null = null, 补 = {}) => ({ triggerEvent: "发货", retention: false, percent, amount, currency: "CNY", ...补 });
    const 全款 = { 数: 100, 币种: "CNY" }, 判 = (...段们: ReturnType<typeof 段>[]) => 发货后才付({ 段们, 全款 });
    expect([判(段(100)), 判(段(33.3), 段(66.7)), 判(段(null, 40.1), 段(null, 59.9))]).toEqual([true, true, true]);
    expect([判(), 判(段(50)), 判(段(50), 段(60)), 判(段(50), 段(null, 50)), 判(段(null, 99.99)), 判(段(null))]).toEqual([false, false, false, false, false, false]);
    expect(发货后才付({ 段们: [段(null, 100)], 全款: null })).toBe(false);
    expect([判(段(100, null, { retention: true })), 判(段(100, null, { triggerEvent: "开票" }))]).toEqual([false, false]);
    // 质保金算进合计：95＋5 是全款；100＋5 超了，录错的照拦
    expect([判(段(100), 段(5, null, { retention: true })), 判(段(95), 段(5, null, { retention: true }))]).toEqual([false, true]);
  });
  it("不要票的结清不查开票，别的照查；还没定照查", async () => {
    await 开(true);
    const p = await 结清项目({ settleStatus: "已确认" }); await 记回款(p.id, true);
    await prisma.entProjectFinance.create({ data: { projectId: p.id, invoiceWish: "还没定" } });
    expect((await 挂(p.id)).财务等待?.缺).toEqual(["已开票"]);
    await prisma.entProjectFinance.update({ where: { projectId: p.id }, data: { invoiceWish: "不要票" } });
    expect(await 点结清(p.id)).toMatchObject({ ok: true });
  });
  it("选「拦」时标了不要票：首款没确认过不去；结算没确认、没收齐也过不去", async () => {
    await 开(true);
    const p = await 首款项目(); await 记回款(p.id);
    await prisma.entProjectFinance.create({ data: { projectId: p.id, invoiceWish: "不要票" } });
    expect(await 推首款(p.id)).toMatchObject({ ok: false });
    const q = await 结清项目();
    await prisma.entProjectFinance.create({ data: { projectId: q.id, invoiceWish: "不要票" } });
    expect((await 挂(q.id)).财务等待?.缺).toEqual(["结算财务确认", "回款收齐"]);
    expect(await 点结清(q.id)).toMatchObject({ ok: false });
  });
  it("无定金、合同写发货后付款的只免首款：结清三项照查", async () => {
    await 开(true);
    const p = await 结清项目(), q = await 结清项目();
    await prisma.entProjectFinance.create({ data: { projectId: p.id, noDeposit: true } });
    await prisma.entPaymentStage.create({ data: { projectId: q.id, name: "款", percent: 100, currency: "CNY", triggerEvent: "发货" } });
    for (const x of [p, q]) {
      expect((await 挂(x.id)).财务等待?.缺).toEqual(["结算财务确认", "已开票", "回款收齐"]);
      expect(await 点结清(x.id)).toMatchObject({ ok: false });
    }
  });
  it("平台单结清：「按实际到账结清」代替已开票和收齐，结算确认照查；取消平台单标记后照普通单查", async () => {
    await 开(true);
    const p = await 结清项目(), 缺 = async () => (await 挂(p.id)).财务等待?.缺;
    const 改财 = (data: Record<string, unknown>) => prisma.entProjectFinance.update({ where: { projectId: p.id }, data });
    await prisma.entProjectFinance.create({ data: { projectId: p.id, platformOrder: true } });
    expect(await 缺()).toEqual(["结算财务确认", "财务点「按实际到账结清」"]);
    await 改财({ actualSettledAt: new Date(T0) });
    expect(await 缺()).toEqual(["结算财务确认"]);
    expect(await 点结清(p.id)).toMatchObject({ ok: false });
    await 改财({ platformOrder: false });
    expect(await 缺()).toEqual(["结算财务确认", "已开票", "回款收齐"]);
    await 改财({ platformOrder: true });
    await prisma.project.update({ where: { id: p.id }, data: { settleStatus: "已确认" } });
    expect(await 点结清(p.id)).toMatchObject({ ok: true });
  });
});

describe("开着、只提醒", () => {
  it("首款：预检和真推都放行，页面写清还差什么，推成后财务收一条；没记回款的仍差必填", async () => {
    await 开(true); await 提醒();
    const 空 = await 首款项目();
    expect(await 推首款(空.id)).toMatchObject({ ok: false });
    expect(await 财务通知()).toEqual([]);
    const p = await 首款项目(); await 记回款(p.id);
    const 数据 = await 挂(p.id);
    expect(数据.财务等待).toBeUndefined();
    expect(数据.财务板块?.提醒).toEqual({ 步: "首款到账", 缺: ["首款回款财务确认"], 等谁: ["测试财务甲"] });
    const 画 = renderToStaticMarkup(createElement(进程尾条, { p: { 必填: { 还差: [] }, result: null, ...数据 }, 齐话: "齐了" }));
    expect(画).toContain("可以往下走，财务还差：首款回款财务确认"); expect(画).toContain("齐了");
    expect(await 以(销售, () => 看板推进预检(p.id, { phase: "订单", node: "生产备货" }))).toEqual({ ok: true, 还差: [] });
    expect(await 财务通知()).toEqual([]);
    expect(await 推首款(p.id)).toMatchObject({ ok: true });
    expect(await 财务通知()).toEqual([{ title: "项目「编造项目甲」已过首款到账，财务还差：首款回款财务确认", userId: 财务.id }]);
  });
  it("结清：能点；结算仍是待确认，财务收一条提醒；两个勾没打照旧点不了", async () => {
    await 开(true); await 提醒();
    const q = await 结清项目({ balanceSettled: false });
    expect(await 点结清(q.id)).toMatchObject({ ok: false });
    expect(await 以(销售, () => 勾交付(销售, q.id, "balanceSettled", true))).toMatchObject({ ok: true });
    expect(await 点结清(q.id)).toMatchObject({ ok: true });
    expect(await prisma.project.findUnique({ where: { id: q.id }, select: { result: true, settleStatus: true } })).toEqual({ result: "交付结清", settleStatus: "待确认" });
    expect((await 财务通知()).map((x) => x.title)).toEqual(["项目「编造项目甲」已过交付结清，财务还差：结算财务确认、已开票、回款收齐"]);
  });
});

describe("没设过两道拦 = 只提醒，发货放行照拦（财务-壬）", () => {
  const 没设过 = async () => { await prisma.setting.deleteMany({ where: { key: { in: Object.values(两道拦键) } } }); await 载(); };
  it("首款到账：能往下走并写清差什么、等谁；过「生产备货」仍要财务放行", async () => {
    await 开(true); await 没设过();
    const p = await 首款项目(); await 记回款(p.id);
    expect((await 挂(p.id)).财务板块?.提醒).toEqual({ 步: "首款到账", 缺: ["首款回款财务确认"], 等谁: ["测试财务甲"] });
    expect(await 推首款(p.id)).toMatchObject({ ok: true });
    await prisma.project.update({ where: { id: p.id }, data: { stockStatus: "已备货" } });
    expect(await 以(销售, () => 改节点(销售, p.id, { phase: "订单", node: "物流运输" }))).toEqual({ ok: false, error: 没放行推进话 });
  });
  it("交付结清：能点结清，财务收一条写明差什么的提醒", async () => {
    await 开(true); await 没设过();
    const q = await 结清项目();
    expect(await 点结清(q.id)).toMatchObject({ ok: true });
    expect((await 财务通知()).map((x) => x.title)).toEqual(["项目「编造项目甲」已过交付结清，财务还差：结算财务确认、已开票、回款收齐"]);
  });
});

describe("首款、结清各设各的", () => {
  it.each([["照旧拦", "照旧拦"], ["照旧拦", "提醒"], ["提醒", "照旧拦"], ["提醒", "提醒"]] as [拦, 拦][])("首款%s、结清%s：各按各的走，只提醒的那步推成后财务收一条", async (首, 清) => {
    await 开(true); await 设(首, 清);
    const p = await 首款项目(), q = await 结清项目(); await 记回款(p.id);
    expect(!!(await 挂(p.id)).财务等待).toBe(首 === "照旧拦"); expect(!!(await 挂(q.id)).财务等待).toBe(清 === "照旧拦");
    expect(await 推首款(p.id)).toMatchObject({ ok: 首 === "提醒" }); expect(await 点结清(q.id)).toMatchObject({ ok: 清 === "提醒" });
    expect((await 财务通知()).filter((x) => x.title.includes("已过")).length).toBe([首, 清].filter((x) => x === "提醒").length);
  });
});

describe("停在这两步时的别的入口", () => {
  const 各拦法 = [["照旧拦"], ["提醒"]] as [拦][];
  const 已过 = async () => (await 财务通知()).filter((x) => x.title.includes("已过")).length;
  const 停着 = async (id: string, node: string) => expect(await prisma.project.findUnique({ where: { id }, select: { node: true, result: true } })).toEqual({ node, result: null });
  it.each(各拦法)("首页 AI 确认推进卡（%s）：和手动推一样拦、一样放", async (v) => {
    await 开(true); await 设(v, v);
    const p = await 首款项目(), q = await 结清项目(); await 记回款(p.id);
    const 点卡 = (id: string, 目标: string, 到: Record<string, unknown>, 从阶段: string) => 以(销售, async () => 做项目卡({ id: `卡${id}`, kind: "project_node", customerId: 客户, customerName: "编造客户一", reason: "人说的", targetId: id, targetName: "编造项目甲", 目标, 原因: "", 异常类别: "", 到, 从阶段 } as never, 销售, await getBusiness()));
    const a = await 点卡(p.id, "生产备货", { phase: "订单", node: "生产备货" }, "商机"), b = await 点卡(q.id, "交付结清", { phase: "订单", node: "尾款结算", result: "交付结清" }, "订单");
    if (v === "提醒") { expect([a, b]).toMatchObject([{ ok: true }, { ok: true }]); expect(await 已过()).toBe(2); return; }
    expect(a).toMatchObject({ ok: false, error: expect.stringContaining("首款回款财务确认") }); expect(b).toMatchObject({ ok: false, error: expect.stringContaining("结算财务确认") });
    await 停着(p.id, "首款到账"); await 停着(q.id, "尾款结算"); expect(await 已过()).toBe(0);
  });
  it.each(各拦法)("记沟通顺手推进（%s）：沟通记得上，项目停着，不发「已过」", async (v) => {
    await 开(true); await 设(v, v);
    const p = await 首款项目(), q = await 结清项目(); await 记回款(p.id);
    for (const x of [p, q]) {
      const r = await 以(销售, () => 记项目沟通(销售, x.id, { type: "PHONE", content: "电话里说了付款安排", occurredAt: new Date(T0).toISOString(), 下一步时间: 北京日(new Date(T0 + 172_800_000)), 阶段: x.phase, 明确回复: false } as never, new Date(T0)));
      expect(r).toMatchObject({ ok: true }); expect((r as { 自动推到?: string[] }).自动推到 ?? []).toEqual([]);
      await 停着(x.id, x.node);
    }
    expect(await 已过()).toBe(0);
  });
  it.each(各拦法)("自动推进（%s）：必填齐了也停着等人点，不替人过这两步", async (v) => {
    await 开(true); await 设(v, v);
    const p = await 首款项目(), q = await 结清项目(); await 记回款(p.id);
    for (const x of [p, q]) {
      expect(await 以(销售, () => prisma.$transaction((tx) => 按必填推进(tx, 推进规则, 销售, x.id)))).toEqual([]);
      await 停着(x.id, x.node);
    }
    expect(await 已过()).toBe(0);
  });
});

describe("设置", () => {
  it("只有系统管理员能改，财务和销售改不了；乱传不收；首款、结清各记各的日志；总开关关着改不了", async () => {
    await 开(true);
    const 现 = async () => [await 两道拦怎么拦("首款到账"), await 两道拦怎么拦("交付结清")];
    for (const u of [销售, 财务]) for (const 步 of ["首款到账", "交付结清"] as const) expect(await 以(u, () => 设首款结清拦法(步, "提醒"))).toEqual({ ok: false, error: "只有系统管理员能改这项设置" });
    expect(await 以(管, () => 设首款结清拦法("首款到账", "乱传" as never))).toEqual({ ok: false, error: "只能选照旧拦或只提醒" });
    expect(await 以(管, () => 设首款结清拦法("乱传" as never, "提醒"))).toEqual({ ok: false, error: "要改首款还是结清？" });
    expect(await 现()).toEqual(["照旧拦", "照旧拦"]);
    const 日志 = async () => (await prisma.auditLog.findMany({ where: { entityId: { in: Object.values(两道拦键) } }, orderBy: { at: "asc" }, select: { entityId: true, summary: true } }));
    expect(await 日志()).toEqual([]);
    expect(await 以(管, () => 设首款结清拦法("首款到账", "提醒"))).toEqual({ ok: true });
    expect(await 现()).toEqual(["提醒", "照旧拦"]);
    expect(await 以(管, () => 设首款结清拦法("首款到账", "提醒"))).toEqual({ ok: true }); // 没变不重记
    expect(await 日志()).toEqual([{ entityId: 两道拦键.首款到账, summary: "首款没经财务确认时改成只提醒、不拦" }]);
    expect(await 以(管, () => 设首款结清拦法("交付结清", "提醒"))).toEqual({ ok: true });
    expect((await 日志()).filter((x) => x.entityId === 两道拦键.交付结清)).toEqual([{ entityId: 两道拦键.交付结清, summary: "结清时财务项没齐改成只提醒、不拦" }]);
    await 开(false);
    expect(await 以(管, () => 设首款结清拦法("首款到账", "照旧拦"))).toEqual({ ok: false, error: "先打开「财务板块」" });
  });
  const 画 = async () => renderToStaticMarkup(createElement(FinanceGateMode, { 开着: true, ctx: { value: await 设置页两道拦(), 能改: true, 忙: () => false } as never }));
  it("总开关关着：设置页一格都不下发、不画；开着下发两行，各是各的", async () => {
    await 提醒(); await 开(false);
    expect(await 设置页两道拦()).toEqual({}); expect(await 画()).toBe("");
    await 开(true); await 设("提醒", "照旧拦");
    expect(await 设置页两道拦()).toEqual({ 财务两道拦: { 起作用: true, 推进开: true, 拦法: { 首款到账: "提醒", 交付结清: "照旧拦" }, 低价: "附同意可继续" } });
    const h = await 画(); expect(h).toContain("首款没经财务确认时"); expect(h).toContain("结清时财务项没齐"); expect(h).not.toContain("现在不拦");
  });
  it("财务确认关着：真的不拦，设置页两行都写明「现在不拦」，不写照旧拦", async () => {
    await 开(true); await 写能力开关("finance-proof", false); 刷();
    const p = await 首款项目(); await 记回款(p.id);
    expect(await 推首款(p.id)).toMatchObject({ ok: true });
    const h = await 画(); expect(h.split("财务确认没打开，现在不拦").length - 1).toBe(2); expect(h).not.toContain("照旧拦");
  });
  it.each([
    { 确认: true, 推进: true, 话: null },
    { 确认: true, 推进: false, 话: "节点推进没打开，现在不拦" },
    { 确认: false, 推进: true, 话: "财务确认没打开，现在不拦" },
    { 确认: false, 推进: false, 话: "财务确认没打开，现在不拦" },
  ])("财务确认 $确认、节点推进 $推进：两行写的和真拦不拦对得上", async ({ 确认, 推进, 话 }) => {
    await 开(true); await 写能力开关("finance-proof", 确认); await 载();
    await setSetting("orgRules", { ...推进规则, 节点推进: { ...推进规则.节点推进, 开: 推进 } });
    // 底下那行「财务确认：…」跟天数一起出，天数在真页面上由 SettingsBody 拼
    const 现 = (await 设置页两道拦()).财务两道拦;
    const h = renderToStaticMarkup(createElement(FinanceGateMode, { 开着: true, ctx: { value: { 财务两道拦: { ...现, 天数: { 到期: 7, 验收: 15 }, 识别开: false } }, 能改: true, 忙: () => false } as never }));
    expect(h.includes("照旧拦")).toBe(话 === null);
    if (话) expect(h.split(话).length - 1).toBe(2);
    else expect(h).not.toContain("现在不拦");
    expect(h).toContain(`财务确认：${确认 ? "已打开" : "没打开"}`);
  });
});

describe("财务页四个页签和项目页占位（财务界面-01）", () => {
  const 页 = async (u: 人, sp: Record<string, string> = {}) => 以(u, async () => renderToStaticMarkup(await InvoicingPage({ searchParams: Promise.resolve(sp) })));
  const 选中 = (h: string) => /role="tab"[^>]*aria-selected="true"[^>]*>([^<]*)</.exec(h)?.[1];
  // antd 的自动编号每次渲染不同，比对前抹掉
  const 抹号 = (h: string) => h.replace(/_R_[0-9a-z]*_|:r[0-9a-z]+:/g, "");

  it("总开关关着：页名还是开票、没有页签，带不带 tab 参数都一样", async () => {
    await 开(false);
    const 原 = 抹号(await 页(财务));
    expect(原).toContain("<h1>开票</h1>"); expect(原).not.toContain('role="tab"');
    for (const tab of ["待办", "总览", "批次", "开票"]) expect(抹号(await 页(财务, { tab }))).toBe(原);
  });
  // 平台批次页打开后才读数，服务端那一版是空的；它的空态在 ent-finance-ui-batches-page.ui.test.ts 里核
  it("开着：默认待办，前三个页签各放一句空态、不带开票列表；不认识的参数当待办", async () => {
    await 开(true);
    for (const [sp, 名, 话] of [[{}, "待办", "现在没有要办的"], [{ tab: "乱写" }, "待办", "现在没有要办的"], [{ tab: "总览" }, "总览", "还没有已签约的订单"], [{ tab: "批次" }, "平台批次", ""]] as const) {
      const h = await 页(财务, sp);
      expect(h).toContain("<h1>财务</h1>"); expect(选中(h)).toBe(名); expect(h).toContain(话);
      expect(h).not.toContain("可开票金额"); expect(h).not.toContain("导出核对表");
    }
    expect([...(await 页(财务)).matchAll(/role="tab"[^>]*>([^<]*)</g)].map((m) => m[1])).toEqual(["待办", "总览", "平台批次", "开票列表"]);
  });
  it("开着的「开票列表」页签：原整页照旧（页名、页签条、开票申请那块之外和关着时一样）", async () => {
    await 建({ phase: "订单", node: "生产备货", signDate: new Date(T0) });
    await 开(false); const 原 = 抹号(await 页(财务));
    await 开(true); const h = 抹号(await 页(财务, { tab: "开票" }));
    expect(选中(h)).toBe("开票列表"); expect(h).toContain("编造客户一");
    expect(h).toContain('data-testid="invoice-ask-list"'); expect(h).toContain("导出核对表");
    const 去页签 = h.replace(/<div[^>]*role="tablist"[\s\S]*?<\/div>/, "").replace(/<section class="inv-asks"[\s\S]*?<\/section>/, "").replace("<h1>财务</h1>", "<h1>开票</h1>");
    expect(去页签).toBe(原);
  });
  it("开着：进不了财务页的人，哪个页签都是没有权限", async () => {
    await 开(true);
    for (const tab of ["待办", "总览", "批次", "开票"]) {
      const h = await 页(销售, { tab });
      expect(h).not.toContain('role="tab"'); expect(h).not.toContain("还没有");
    }
  });
  it("项目页：没有发货单时发货进度和发货卡读法回空不下发", async () => {
    await 开(true);
    const p = await 首款项目();
    const 键 = ["发货进度", "发货"] as const;
    const 数据 = (await 挂(p.id)).财务板块!;
    for (const k of 键) expect(k in 数据.卡).toBe(false);
    expect(数据.卡.平台单).toMatchObject({ 平台单: false, 能标: true });
    const 假 = { 卡: {} } as never;
    for (const 位 of ["顶上", "总览价", "单独价", "办理"] as const) expect(renderToStaticMarkup(createElement(FinanceSlots, { 位, projectId: p.id, 数据: 假 }))).toBe("");
  });
});

describe("老单两道拦一律不拦（界面-18 第 3 条）", () => {
  const 天 = 86_400_000, 启 = 1_700_000_000_000; // 固定的过去时刻：进订单要填签约日期，不能填在将来
  // 进订单要填签约日期（弹窗里填的），默认填打开以后的：老单认不认不靠它
  const 推 = (id: string, 签于 = 启 + 天) => 以(销售, () => 改节点(销售, id, { phase: "订单", node: "生产备货", result: null }, undefined, { 签约日期: 北京日(new Date(签于)) }));
  const 记 = (projectId: string, at: number, [fromPhase, fromNode]: [string, string], [toPhase, toNode]: [string, string]) => prisma.projectNodeLog.create({ data: { projectId, userId: 销售.id, at: new Date(at), fromPhase, fromNode, toPhase, toNode } });
  const 进首款 = (id: string, at: number) => 记(id, at, ["商机", "签订合同"], ["商机", "首款到账"]);
  const 进订单 = (id: string, at: number) => 记(id, at, ["商机", "首款到账"], ["订单", "生产备货"]);
  /** 首款到账的单：合同状态已生效、没有合同记录、没有签约日期（正式库那批的样子） */
  const 首款单 = async (建于: number, 进于: number | null, 补: Record<string, unknown> = {}) => {
    const p = await 建({ phase: "商机", node: "首款到账", contractStatus: "已生效", createdAt: new Date(建于), ...补 });
    if (进于 != null) await 进首款(p.id, 进于);
    await 记回款(p.id);
    return p;
  };
  const 老首款 = () => 首款单(启 - 2 * 天, 启 - 天);
  const 新首款 = () => 首款单(启 + 天, 启 + 2 * 天);
  const 结清单 = async (老: boolean) => {
    const at = 老 ? 启 - 天 : 启 + 2 * 天;
    const p = await 结清项目({ createdAt: new Date(老 ? 启 - 2 * 天 : 启 + 天) });
    await 进订单(p.id, at);
    return p;
  };
  const 开板块 = async (首: 拦 = "照旧拦", 清: 拦 = "照旧拦") => { await 记启用时间(new Date(启)); await 开(true); await 设(首, 清); };

  it.each([
    ["老单", "选提醒", "提醒", "提醒", true, true, true],
    ["老单", "选照旧拦", "照旧拦", "照旧拦", true, true, true],
    ["老单", "首款提醒、结清照旧拦", "提醒", "照旧拦", true, true, true],
    ["新单", "选提醒", "提醒", "提醒", false, true, true],
    ["新单", "选照旧拦", "照旧拦", "照旧拦", false, false, false],
    ["新单", "首款提醒、结清照旧拦", "提醒", "照旧拦", false, true, false],
  ] as const)("%s × %s", async (_, __, 首, 清, 老, 首过, 清过) => {
    await 开板块(首, 清);
    expect(await 推((await (老 ? 老首款() : 新首款())).id, 老 ? 启 - 天 : 启 + 2 * 天)).toMatchObject({ ok: 首过 });
    expect(await 点结清((await 结清单(老)).id)).toMatchObject({ ok: 清过 });
  });

  it("没有任何节点记录、打开前就建好停在首款到账：算老单；看板预检放行", async () => {
    await 开板块();
    const p = await 首款单(启 - 2 * 天, null);
    expect(await 以(销售, () => 看板推进预检(p.id, { phase: "订单", node: "生产备货" }))).toEqual({ ok: true, 还差: [] });
    // 只有项目页「完成节点」要知道这一步弹签约日期框（T-1215）
    expect(await 以(销售, () => 看板推进预检(p.id, { phase: "订单", node: "生产备货" }, "完成节点"))).toEqual({ ok: true, 还差: [], 要签约日期: true });
    expect(await 推(p.id)).toMatchObject({ ok: true });
  });
  it("打开前建的单、打开后才进首款到账：照拦；倒退再推进来也不变", async () => {
    await 开板块();
    const p = await 首款单(启 - 2 * 天, 启 + 天);
    expect(await 推(p.id)).toMatchObject({ ok: false });
    await 记(p.id, 启 + 2 * 天, ["商机", "首款到账"], ["商机", "签订合同"]); await 进首款(p.id, 启 + 3 * 天);
    expect(await 推(p.id)).toMatchObject({ ok: false });
  });
  it("老单打开后退回又推进来，仍是老单", async () => {
    await 开板块();
    const p = await 老首款();
    await 记(p.id, 启 + 天, ["商机", "首款到账"], ["商机", "签订合同"]); await 进首款(p.id, 启 + 2 * 天);
    expect(await 推(p.id)).toMatchObject({ ok: true });
  });
  it("板块关着：老单照旧拦，页面字段和原来一样", async () => {
    await 记启用时间(new Date(启)); await 开(false);
    const p = await 老首款();
    expect(await 推(p.id)).toMatchObject({ ok: false });
    expect(await 挂(p.id)).toEqual({ 财务等待: { 步: "首款到账", 缺: ["首款回款财务确认"], 等谁: ["测试财务甲"] } });
    expect(await 点结清((await 结清单(true)).id)).toMatchObject({ ok: false });
  });
  it("老单页面不写在等谁；推成、结清都不催财务补（打开前登记的不进待办也不催）；新单照发", async () => {
    await 开板块();
    const p = await 老首款();
    const 数据 = await 挂(p.id);
    expect(数据.财务等待).toBeUndefined();
    const 画 = renderToStaticMarkup(createElement(进程尾条, { p: { 必填: { 还差: [] }, result: null, ...数据 }, 齐话: "齐了" }));
    expect(画).toContain("可以往下走，财务还差：首款回款财务确认");
    expect(画).not.toMatch(/在等|等财务|处理/);
    expect(await 推(p.id)).toMatchObject({ ok: true });
    expect(await 财务通知()).toEqual([]);
    const q = await 结清单(true);
    const 发 = async () => (await 以(销售, async () => 财务拦下(prisma, 推进规则, await 权限组织(), (await prisma.project.findUnique({ where: { id: q.id } }))!, { 往前: false, 点交付结清: true })))!.发提醒();
    expect(await 发()).toBeNull();
    expect(await 财务通知()).toEqual([]);
    await 设("提醒", "提醒");
    expect(await 推((await 新首款()).id, 启 + 2 * 天)).toMatchObject({ ok: true });
    expect((await 财务通知()).filter((n) => n.title.includes("已过首款到账，财务还差"))).toHaveLength(1);
  });
  it("老单过了首款那道，到结清那道仍是老单", async () => {
    await 开板块();
    const p = await 老首款();
    expect(await 推(p.id)).toMatchObject({ ok: true });
    await prisma.project.update({ where: { id: p.id }, data: { node: "尾款结算", balanceSettled: true, acceptancePassed: true } });
    expect(await 点结清(p.id)).toMatchObject({ ok: true });
    expect(await 老单吗(p.id)).toBe(true);
  });
  const 补合同 = (projectId: string) => prisma.entProjectContract.create({ data: { projectId, amount: 120000, currency: "CNY", createdAt: new Date(启 + 天) } });
  it.each([
    ["停在首款到账、没签约日期", () => 老首款()],
    ["打开前签约、还在签订合同", () => 建({ phase: "商机", node: "签订合同", signDate: new Date(启 - 天), createdAt: new Date(启 - 2 * 天) })],
  ] as const)("老单打开后补录首份合同不翻成新单（%s）", async (_, 造) => {
    await 开板块();
    const p = await 造();
    expect(await 老单吗(p.id)).toBe(true);
    await 补合同(p.id);
    expect(await 老单吗(p.id)).toBe(true);
  });
  it("打开后才签约的单录合同仍是新单", async () => {
    await 开板块();
    const p = await 建({ phase: "商机", node: "签订合同", contractStatus: "已生效", signDate: new Date(启 + 天), createdAt: new Date(启 - 2 * 天) });
    await 补合同(p.id);
    expect(await 老单吗(p.id)).toBe(false);
  });
});

describe("签约日期认老单的条件（界面-18 返修）", () => {
  const 天 = 86_400_000, 时 = 3_600_000, 启 = 1_700_000_000_000; // 启 = 北京时间当天早上
  const 日 = (at: number) => new Date(`${北京日(at)}T00:00:00+08:00`);
  const 记 = (projectId: string, at: number, [fromPhase, fromNode]: [string, string], [toPhase, toNode]: [string, string]) => prisma.projectNodeLog.create({ data: { projectId, userId: 销售.id, at: new Date(at), fromPhase, fromNode, toPhase, toNode } });
  const 进首款 = (id: string, at: number) => 记(id, at, ["商机", "签订合同"], ["商机", "首款到账"]);
  const 开板块 = async () => { await 记启用时间(new Date(启)); await 开(true); await 设("照旧拦", "照旧拦"); };
  const 推 = (id: string) => 以(销售, () => 改节点(销售, id, { phase: "订单", node: "生产备货", result: null }, undefined, { 签约日期: 北京日(启 + 时) }));
  const 首款单 = async (建于: number, 进于: number, 补: Record<string, unknown> = {}) => {
    const p = await 建({ phase: "商机", node: "首款到账", createdAt: new Date(建于), ...补 });
    await 进首款(p.id, 进于); await 记回款(p.id);
    return p;
  };
  const 订单单 = async (建于: number, 补: Record<string, unknown>, 进于: number | null = 启 + 3 * 时) => {
    const p = await 结清项目({ createdAt: new Date(建于), ...补 });
    // 从签订合同直接进订单：没经过首款到账，认不认老单只看签约日期（和合同、节点记录）
    if (进于 != null) await 记(p.id, 进于, ["商机", "签订合同"], ["订单", "生产备货"]);
    return p;
  };
  const 日志 = (projectId: string, at: number, summary: string) => prisma.auditLog.create({ data: { userId: 销售.id, userName: "测试销售甲", action: "update", entity: "Project", entityId: projectId, summary, at: new Date(at) } });
  const 改签约 = async (id: string, at: number) => expect(await 以(销售, () => 存签约日期(销售, id, 北京日(at)))).toMatchObject({ ok: true });
  /** 两道拦和总览（老单吗）对同一单的判法 */
  const 判 = async (id: string) => ({ 拦认: await 两道拦老单(id, prisma), 总览: await 老单吗(id) });
  const 新 = { 拦认: false, 总览: false }, 老 = { 拦认: true, 总览: true };

  it("打开当天、打开之后新签的单，结清照拦", async () => {
    await 开板块();
    const p = await 订单单(启 + 时, { signDate: 日(启 + 3 * 时) });
    expect(await 点结清(p.id)).toMatchObject({ ok: false });
    expect(await 判(p.id)).toEqual(新);
  });
  it("打开后新建的单，项目页把签约日期改到打开前，首款照拦", async () => {
    await 开板块();
    const p = await 首款单(启 + 时, 启 + 2 * 时);
    await 改签约(p.id, 启 - 天);
    expect(await 推(p.id)).toMatchObject({ ok: false });
    expect(await 判(p.id)).toEqual(新);
  });
  it("打开前建、打开后才进首款，签约日期填打开当天，首款照拦", async () => {
    await 开板块();
    const p = await 首款单(启 - 天, 启 + 2 * 时);
    await 改签约(p.id, 启 + 2 * 时);
    expect(await 推(p.id)).toMatchObject({ ok: false });
    expect(await 判(p.id)).toEqual(新);
  });
  it("打开前建的商机打开后才签、日期往前填（项目页），首款照拦", async () => {
    await 开板块();
    const p = await 首款单(启 - 3 * 天, 启 + 2 * 时);
    await 改签约(p.id, 启 - 2 * 天);
    expect(await 推(p.id)).toMatchObject({ ok: false });
    expect(await 判(p.id)).toEqual(新);
  });
  it("项目名里写成改动记录的样子，骗不过", async () => {
    await 开板块();
    const p = await 首款单(启 - 3 * 天, 启 + 2 * 时);
    await prisma.project.update({ where: { id: p.id }, data: { name: "甲」签约日期：2000-01-01 → 2000-01-02" } });
    await 改签约(p.id, 启 - 2 * 天);
    expect(await 推(p.id)).toMatchObject({ ok: false });
    expect(await 判(p.id)).toEqual(新);
  });
  it("打开前到过首款、没签约日期也没合同：两道拦和总览都算老单", async () => {
    await 开板块();
    const p = await 建({ phase: "商机", node: "首款到账", signDate: null, createdAt: new Date(启 - 天) });
    await 进首款(p.id, 启 - 时);
    expect(await 判(p.id)).toEqual(老);
  });
  it("打开后推进弹窗里往前填签约日期，之后到结清照拦", async () => {
    await 开板块();
    const p = await 首款单(启 - 3 * 天, 启 + 2 * 时);
    await prisma.entProjectPayment.updateMany({ where: { projectId: p.id }, data: { confirmedAt: new Date(启 + 时), confirmedById: 财务.id } });
    expect(await 以(销售, () => 改项目节点(p.id, { phase: "订单", node: "生产备货", result: null }, undefined, undefined, undefined, 北京日(启 - 天)))).toMatchObject({ ok: true });
    expect(await 判(p.id)).toEqual(新);
  });
  it("打开后经历史留存划转带进早日期，结清照拦", async () => {
    await 开板块();
    const p = await 订单单(启 - 3 * 天, { signDate: 日(启 - 天) });
    await prisma.entLegacyTransfer.create({ data: { projectId: p.id, customerId: 客户, byUserId: 销售.id, fromPhase: "商机", fromNode: "签订合同", toPhase: "订单", toNode: "生产备货", reason: "编造理由", signDate: 日(启 - 天), status: "已生效", decidedAt: new Date(启 + 3 * 时) } });
    expect(await 点结清(p.id)).toMatchObject({ ok: false });
    expect(await 判(p.id)).toEqual(新);
  });
  it.each([
    ["打开后建、没有进入记录（导入）、日期填打开前", 启 + 时, { signDate: 日(启 - 30 * 天), contractStatus: "已生效" }, null],
    ["打开后建、没有进入记录、只有合同状态", 启 + 时, { contractStatus: "已生效" }, null],
    ["打开后建、记录是订单里挪节点", 启 + 时, { signDate: 日(启 - 天) }, "订单内"],
  ] as const)("%s：结清照拦，两处都是新单", async (_, 建于, 补, 记法) => {
    await 开板块();
    const p = await 订单单(建于, { ...补 }, null);
    if (记法) await 记(p.id, 启 + 3 * 时, ["订单", "生产备货"], ["订单", "尾款结算"]);
    expect(await 点结清(p.id)).toMatchObject({ ok: false });
    expect(await 判(p.id)).toEqual(新);
  });

  // —— 误拦：在跑的老单照旧放行 ——
  it.each([
    ["打开前签约、没有任何改动记录", async () => {}],
    ["打开前就填下了早日期，打开后又改成另一个早日期", async (id: string) => { await 日志(id, 启 - 天, `项目「编造项目甲」签约日期：没填 → ${北京日(启 - 2 * 天)}`); await 日志(id, 启 + 时, `项目「编造项目甲」签约日期：${北京日(启 - 2 * 天)} → ${北京日(启 - 3 * 天)}`); }],
    ["最早一条记录的改前值就是早日期（原值怎么来的没记到）", async (id: string) => { await 日志(id, 启 + 时, `项目「编造项目甲」签约日期：${北京日(启 - 2 * 天)} → ${北京日(启 - 3 * 天)}（来自飞书卡片）`); }],
  ] as const)("老单放行：%s", async (_, 造) => {
    await 开板块();
    const p = await 订单单(启 - 5 * 天, { signDate: 日(启 - 3 * 天) }, 启 + 3 * 时);
    await 造(p.id);
    expect(await 点结清(p.id)).toMatchObject({ ok: true });
    expect(await 判(p.id)).toEqual(老);
  });
  it.each([
    ["打开当天打开之前就签了、启用前录过合同（含已作废）", async (id: string) => { await prisma.entProjectContract.create({ data: { projectId: id, amount: 120000, currency: "CNY", status: "作废", createdAt: new Date(启 - 时) } }); }],
    ["打开当天打开之前就进了首款", async (id: string) => { await 进首款(id, 启 - 时); }],
    ["进首款的时刻正好等于启用时刻", async (id: string) => { await 进首款(id, 启); }],
  ] as const)("老单放行，不靠日期：%s", async (_, 造) => {
    await 开板块();
    const p = await 建({ phase: "商机", node: "首款到账", signDate: 日(启), createdAt: new Date(启 - 天) });
    await 造(p.id); await 记回款(p.id);
    expect(await 推(p.id)).toMatchObject({ ok: true });
    expect(await 判(p.id)).toEqual(老);
  });
  it("改动记录一次查一批，不随单数涨", async () => {
    await 开板块();
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await 订单单(启 - 5 * 天, { signDate: 日(启 - 3 * 天) })).id);
    // Prisma 的表对象每次现取，spyOn 拦不住，直接换掉这两个读法数次数
    const 次 = { 日志: 0, 划转: 0 };
    const 数 = (表: object, 记数: keyof typeof 次) => new Proxy(表, { get: (t, k) => (k === "findMany" ? (a: never) => { 次[记数]++; return (t as { findMany: (x: never) => unknown }).findMany(a); } : Reflect.get(t, k)) });
    const 库 = new Proxy(prisma, { get: (t, k) => (k === "auditLog" ? 数(t.auditLog, "日志") : k === "entLegacyTransfer" ? 数(t.entLegacyTransfer, "划转") : Reflect.get(t, k)) });
    const 出 = await 取新老单时刻(ids, 库);
    expect(次).toEqual({ 日志: 1, 划转: 1 });
    expect(ids.map((id) => 是老单(出.get(id)!))).toEqual([true, true, true]);
  });
});

describe("建议成交价：打开前就停在方案敲定的单只提醒（界面-18 第 1 条）", () => {
  const 天 = 86_400_000, 启 = 1_700_000_000_000;
  const 开板块 = async () => { await 记启用时间(new Date(启)); await 开(true); };
  const 方案单 = (建于: number) => 建({ phase: "商机", node: "方案敲定", createdAt: new Date(建于) });
  const 记节点 = (projectId: string, at: number, fromNode: string, toNode: string) => prisma.projectNodeLog.create({ data: { projectId, userId: 销售.id, at: new Date(at), fromPhase: "商机", fromNode, toPhase: "商机", toNode } });
  const 缺 = async (id: string) => 还差(推进规则, await 读必填数据(prisma as never, (await prisma.project.findUnique({ where: { id } }))!, 推进规则));
  const 推 = (id: string) => 以(销售, () => 改节点(销售, id, { phase: "商机", node: "成交推进", result: null }));

  it.each([
    ["打开前就进了方案敲定", 启 - 3 * 天, async (id: string) => { await 记节点(id, 启 - 天, "痛点挖掘", "方案敲定"); }, true],
    ["打开后才进方案敲定", 启 - 3 * 天, async (id: string) => { await 记节点(id, 启 + 天, "痛点挖掘", "方案敲定"); }, false],
    ["没有进入记录、建得早", 启 - 天, async () => {}, true],
    ["没有进入记录、建得晚", 启 + 天, async () => {}, false],
    ["打开前进过、退回去、打开后又进来", 启 - 4 * 天, async (id: string) => { await 记节点(id, 启 - 3 * 天, "痛点挖掘", "方案敲定"); await 记节点(id, 启 - 2 * 天, "方案敲定", "痛点挖掘"); await 记节点(id, 启 + 天, "痛点挖掘", "方案敲定"); }, true],
    ["打开前没记到进入、打开后退回又进来", 启 - 天, async (id: string) => { await 记节点(id, 启 + 天, "方案敲定", "痛点挖掘"); await 记节点(id, 启 + 2 * 天, "痛点挖掘", "方案敲定"); }, true],
  ] as const)("%s", async (_, 建于, 造记录, 老) => {
    await 开板块();
    const p = await 方案单(建于); await 造记录(p.id);
    expect(await 缺(p.id)).toEqual(老 ? [] : ["建议成交价"]);
    const 数据 = await 挂(p.id);
    expect(!!数据.财务板块?.建议价提醒).toBe(老);
    const 画 = renderToStaticMarkup(createElement(进程尾条, { p: { 必填: { 还差: [] }, result: null, ...数据 }, 齐话: "齐了" }));
    expect(画.includes("参考底价还没填")).toBe(老);
    expect(await 以(销售, () => 看板推进预检(p.id, { phase: "商机", node: "成交推进" }))).toMatchObject({ 还差: 老 ? [] : ["参考底价"] });
    expect(await 推(p.id)).toMatchObject({ ok: 老 });
  });
  it("停在方案敲定的老单：存资料不自动推走，点「完成节点」能走；填了建议价后照常自动推", async () => {
    await 开板块();
    const p = await 方案单(启 - 2 * 天); await 记节点(p.id, 启 - 天, "痛点挖掘", "方案敲定");
    const 自动 = () => prisma.$transaction((tx) => 按必填推进(tx, 推进规则, 销售, p.id));
    expect(await 自动()).toEqual([]);
    await prisma.entProjectFinance.create({ data: { projectId: p.id, suggestedPrice: 1000, suggestedCurrency: "CNY" } });
    expect(await 自动()).toEqual(["成交推进"]);
  });
  it("停在方案敲定的老单：这一步另配了必填、也填齐了，仍不自动推，能点着走", async () => {
    await 开板块();
    const p = await 方案单(启 - 天);
    const 规 = { ...推进规则, 节点推进: { ...推进规则.节点推进, 必填: { 方案敲定: ["项目名称"] } } };
    expect(await prisma.$transaction((tx) => 按必填推进(tx, 规, 销售, p.id))).toEqual([]);
    expect(await 推(p.id)).toMatchObject({ ok: true });
  });
  it("填了建议价的老单不再提醒", async () => {
    await 开板块();
    const p = await 方案单(启 - 天);
    await prisma.entProjectFinance.create({ data: { projectId: p.id, suggestedPrice: 1000, suggestedCurrency: "CNY" } });
    expect((await 挂(p.id)).财务板块?.建议价提醒).toBeUndefined();
  });
  it("没记启用时间：照现在的必填", async () => {
    await 开(true);
    const p = await 方案单(启 - 天);
    expect(await 缺(p.id)).toEqual(["建议成交价"]);
  });
  it("财务板块关着：没有这一项，也不提醒", async () => {
    await 记启用时间(new Date(启)); await 开(false);
    const p = await 方案单(启 - 天);
    expect(await 缺(p.id)).toEqual([]);
    expect((await 挂(p.id)).财务板块).toBeUndefined();
  });
});
