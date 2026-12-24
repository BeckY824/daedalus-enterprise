/**
 * T-1056 财务第一趟第 1 单：首款 / 结清两道拦可切成只提醒、几种单直接放过、项目页挂载点。
 * 总开关 finance-board 关着：新表一次不查，返回和以前逐字一样。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
// 登录的人直接换掉 requireUser / getCurrentUser。不桩 next/headers：以谁的身份 之外的读写按「无请求」不限定，用例自己查库才看得到
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 默认组织规则, type 组织规则 } from "@/lib/project/org-rules";
import { 按必填推进, 改节点, 勾交付, 记项目沟通, 读必填数据 } from "@/lib/project/db";
import { 还差 } from "@/lib/project/required";
import { 看板推进预检 } from "@/app/(app)/projects/actions";
import { 设首款结清拦法 } from "@/app/(app)/settings/finance-gate-actions";
import { 读财务挂载 } from "@/app/(app)/projects/[id]/finance/load";
import { FinanceSlots, 进程尾条 } from "@/app/(app)/projects/[id]/finance/FinanceSlots";
import { 发货后才付 } from "@/lib/project/finance-board/gate-rules";
import { 两道拦怎么拦, 两道拦键, 设两道拦, 设置页两道拦 } from "@/lib/project/finance-board/settings";
import FinanceGateMode from "@/app/(app)/settings/seg/FinanceGateMode";
import { 做项目卡 } from "@/lib/agent/apply-project";
import { getBusiness } from "@/lib/business";
import type { SessionUser } from "@/lib/auth";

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
const 财务通知 = () => prisma.entNotice.findMany({ where: { kind: "财务待办" }, select: { title: true, userId: true } });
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
  客户 = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  刷(); 忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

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
    for (const 位 of ["合同后", "发票后"] as const) expect(renderToStaticMarkup(createElement(FinanceSlots, { 位, projectId: p.id }))).toBe("");
    expect(renderToStaticMarkup(createElement(进程尾条, { p: { 必填: null, result: null }, 齐话: "齐" }))).toBe("");
  });
});

describe("开着、照旧拦（默认）", () => {
  it("普通单首款没确认、结清没齐都拦，页面字段和原来一样", async () => {
    await 开(true);
    const p = await 首款项目(); await 记回款(p.id);
    expect(await 推首款(p.id)).toMatchObject({ ok: false });
    expect((await 挂(p.id)).财务等待?.缺).toEqual(["首款回款财务确认"]);
    expect((await 挂(p.id)).财务板块).toEqual({ 卡: { 建议成交价: expect.objectContaining({ 能看: true, 价: null }), 合同变更: expect.objectContaining({ 缺多合同: true, 可发起: false, 变更们: [] }), 开票申请: expect.objectContaining({ 意向: "还没定", 申请们: [] }) } });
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
    expect(await 设置页两道拦()).toEqual({ 财务两道拦: { 起作用: true, 拦法: { 首款到账: "提醒", 交付结清: "照旧拦" }, 低价: "附同意可继续" } });
    const h = await 画(); expect(h).toContain("首款没经财务确认时"); expect(h).toContain("结清时财务项没齐"); expect(h).not.toContain("现在不拦");
  });
  it("财务确认关着：真的不拦，设置页两行都写明「现在不拦」，不写照旧拦", async () => {
    await 开(true); await 写能力开关("finance-proof", false); 刷();
    const p = await 首款项目(); await 记回款(p.id);
    expect(await 推首款(p.id)).toMatchObject({ ok: true });
    const h = await 画(); expect(h.split("财务确认没打开，现在不拦").length - 1).toBe(2); expect(h).not.toContain("照旧拦");
  });
});
