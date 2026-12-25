/**
 * 界面-05 退款和普通单取消：逐角色、超额、并发、应收实收、关着照旧。数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认回款 } from "@/lib/project/proof-db";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { 付款情况 } from "@/lib/project/finance-board/stage-view-db";
import { 读应收 } from "@/lib/project/finance-board/stage-receivable";
import { 退款话 } from "@/lib/project/finance-board/refund-db";
import { 登记话 } from "@/lib/project/finance-board/refund-new";
import { 取消话 } from "@/lib/project/finance-board/cancel-db";
import { 读退款卡 } from "@/lib/project/finance-board/refund-card";
import { execFileSync } from "node:child_process";
import { 读财务待办 } from "@/lib/project/finance-board/board-todo";
import { 读财务总览 } from "@/lib/project/finance-board/board-sum";
import { 存付款阶段 } from "@/lib/project/finance-board/stage-db";
import * as 动 from "@/app/(app)/projects/[id]/finance/refund-actions";
import { 改项目节点 } from "@/app/(app)/projects/actions";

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

const 到账 = async (amount: number) => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "CNY", amount, userId: 销售.id } })).id;
const 确认 = async (amount: number) => { const id = await 到账(amount); expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true }); return id; };
const 登记 = (u: 人, paymentId: string, amount: number, 变更?: string) => 以(u, () => 动.发起退款Action(项目id, { paymentId, amount, currency: "CNY", reason: "客户多付了", contractChangeId: 变更 }));
const 单们 = () => prisma.entRefund.findMany({ where: { projectId: 项目id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
const 卡 = (u: 人) => 以(u, () => 读退款卡(u as never, 项目id));
const 应收 = () => 以(财务, async () => { const r = await 读应收(prisma as never, 项目id); return r && r !== "平台单" ? r.行们?.[0]?.分 : r; });
const 已收 = async () => (await 以(财务, () => 付款情况(财务, 项目id)))!.按币[0].已收;
const 取消项目 = async () => {
  await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "纠纷取消", sort: 0 } });
  await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货", result: "异常状态", exceptionCategoryId: "dispute-cancel", closedAt: new Date(T0) } });
};

describe("登记退款", () => {
  it("负责人、财务、系统管理员能登记，别的销售不能；只能退多收的部分", async () => {
    const p = await 确认(1300);
    expect(await 登记(别人, p, 10)).toMatchObject({ ok: false });
    expect(await 登记(销售, p, 100)).toEqual({ ok: true });
    expect(await 登记(财务, p, 100)).toEqual({ ok: true });
    // 多收 300，已经占了 200
    expect(await 登记(管, p, 101)).toEqual({ ok: false, error: 登记话.超了 });
    expect(await 登记(管, p, 100)).toEqual({ ok: true });
    expect((await 单们()).map((r) => r.kind)).toEqual(["退多付", "退多付", "退多付"]);
  });
  it("没确认的到账、别的币种、空原因、不是减款的变更都拒", async () => {
    const 未 = await 到账(1300);
    expect(await 登记(销售, 未, 10)).toEqual({ ok: false, error: 退款话.到账没确认 });
    const p = await 确认(1300);
    expect(await 以(销售, () => 动.发起退款Action(项目id, { paymentId: p, amount: 10, currency: "USD", reason: "x" }))).toEqual({ ok: false, error: 登记话.币种不对 });
    expect(await 以(销售, () => 动.发起退款Action(项目id, { paymentId: p, amount: 10, currency: "CNY", reason: " " }))).toEqual({ ok: false, error: 退款话.要原因 });
    expect(await 登记(销售, p, 10, "nope")).toEqual({ ok: false, error: 登记话.变更不对 });
    expect(await 单们()).toHaveLength(0);
  });
  it("带减款的合同变更 = 减合同", async () => {
    const c = await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "改金额", status: "已生效", oldAmount: 1000, oldCurrency: "CNY", newAmount: 800, newCurrency: "CNY", reason: "减量", byUserId: 销售.id, effectiveAt: new Date(T0) } });
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 800 } });
    const p = await 确认(1000);
    expect((await 卡(销售))!.变更们.map((x) => x.id)).toEqual([c.id]);
    expect(await 登记(销售, p, 200, c.id)).toEqual({ ok: true });
    expect((await 单们())[0]).toMatchObject({ kind: "减合同", contractChangeId: c.id });
  });
});

describe("确认、退回、撤回", () => {
  it("两人同时确认只成一次；应收不变、实收减", async () => {
    const p = await 确认(1300);
    await 登记(销售, p, 300);
    const id = (await 单们())[0].id;
    const 前 = [await 应收(), await 已收()] as const;
    const 果 = await Promise.all([以(财务, () => 动.确认退款(id)), 以(管, () => 动.确认退款(id))]);
    expect(果.filter((r) => r.ok)).toHaveLength(1);
    expect([await 应收(), await 已收()]).toEqual([前[0], 前[1]! - 300]);
  });
  it("按钮标志和动作权限一致：退回只财务、撤回只发起人、撤销只系统管理员", async () => {
    const p = await 确认(1300);
    await 登记(销售, p, 100);
    const id = (await 单们())[0].id;
    const 标 = async (u: 人) => { const r = (await 卡(u))!.退款们[0]; return [r.能确认, r.能退回, r.能撤回, r.能撤销]; };
    expect(await 标(销售)).toEqual([false, false, true, false]);
    expect(await 标(财务)).toEqual([true, true, false, false]);
    expect(await 卡(别人)).toBeNull();
    expect(await 以(销售, () => 动.确认退款(id))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 动.退回退款Action(id, "不对"))).toEqual({ ok: false, error: 登记话.只财务退回 });
    expect(await 以(财务, () => 动.撤回退款Action(id))).toEqual({ ok: false, error: 登记话.只发起人 });
    expect(await 以(财务, () => 动.退回退款Action(id, "金额不对"))).toEqual({ ok: true });
    expect((await 单们())[0]).toMatchObject({ status: "已退回", returnReason: "金额不对" });
    expect(await 以(销售, () => 动.撤回退款Action(id))).toEqual({ ok: false, error: 登记话.别人先点 });
    await 登记(销售, p, 100);
    const 二 = (await 单们())[1].id;
    expect(await 以(销售, () => 动.撤回退款Action(二))).toEqual({ ok: true });
    await 登记(销售, p, 100);
    const 三 = (await 单们())[2].id;
    await 以(财务, () => 动.确认退款(三));
    expect((await 卡(管))!.退款们[2].能撤销).toBe(true);
    expect((await 卡(财务))!.退款们[2].能撤销).toBe(false);
  });
});

describe("普通单取消", () => {
  it("确认前应收不变；只财务确认；确认后应收 = 留下的；能改；改回进行中清掉", async () => {
    await 确认(600);
    await 取消项目();
    expect((await 卡(财务))!.取消).toMatchObject({ 已核: false, 能确认: true });
    expect((await 卡(销售))!.取消).toMatchObject({ 已核: false, 能确认: false });
    expect(await 应收()).toBe(100000);
    expect(await 以(销售, () => 动.确认取消Action(项目id, { keep: 100 }))).toEqual({ ok: false, error: 取消话.只财务 });
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: 1001 }))).toEqual({ ok: false, error: 取消话.超了 });
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: 100 }))).toEqual({ ok: true });
    expect(await 应收()).toBe(10000);
    expect(await 以(管, () => 动.确认取消Action(项目id, { keep: null }))).toEqual({ ok: false, error: 登记话.别人先点 });
    // 取消核过、多出来的 500 能退，种类 = 取消订单
    const p = (await prisma.entProjectPayment.findFirstOrThrow({ where: { projectId: 项目id } })).id;
    expect(await 登记(销售, p, 500)).toEqual({ ok: true });
    expect((await 单们())[0].kind).toBe("取消订单");
    expect(await 以(财务, () => 动.改留下金额Action(项目id, { keep: null }))).toEqual({ ok: false, error: 取消话.清掉要确认 });
    expect(await 以(财务, () => 动.改留下金额Action(项目id, { keep: 200, 看到留下: 100 }))).toEqual({ ok: true });
    expect(await 应收()).toBe(20000);
    await 以(销售, () => 改项目节点(项目id, { phase: "订单", node: "生产备货", result: null }));
    expect(await prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } })).toMatchObject({ cancelStatus: null, cancelKeepAmount: null });
    expect(await 应收()).toBe(100000);
  });
  it("没约定就空着 = 应收 0；平台单拒", async () => {
    await 取消项目();
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: null }))).toEqual({ ok: true });
    expect(await 应收()).toBe(0);
    await prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { platformOrder: true } });
    expect(await 以(财务, () => 动.改留下金额Action(项目id, { keep: 1 }))).toEqual({ ok: false, error: 取消话.平台单 });
  });
});

describe("待确认取消：待办、卡、两个脚本一个口径", () => {
  const 待办 = () => 以(财务, async () => (await 读财务待办(财务 as never, new Date(T0)))!.取消.map((x) => x.id));
  const 库 = () => process.env.DATABASE_URL!.replace(/^file:/, "");
  const 数字 = (脚本: string, 参: string[]) => {
    const 出 = execFileSync(脚本, 参, { encoding: "utf8" });
    return Number(/待确认的订单取消：(\d+)/.exec(出)![1]);
  };
  const 脚本数 = () => [数字("node_modules/.bin/tsx", ["scripts/finance-open-switches.ts", 库(), "--revert"]), 数字("node", ["--no-warnings", "scripts/finance-inflight-count.mjs", 库()])];
  it("逐格：取消时刻 × 有合同 / 有钱 / 都没有 × 财务行 × 回收站，四处一个数", async () => {
    await prisma.projectExceptionCategory.upsert({ where: { id: "void" }, update: {}, create: { id: "void", name: "作废", sort: 0 } });
    const 原 = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
    const 启 = T0 - 天, 后 = new Date(T0), 前 = new Date(启 - 天);
    // [closedAt, 转异常进度记录的时刻, 算不算打开后]
    const 时刻 = { 打开后: [后, null, true], 打开前: [前, 后, false], 空有记录: [null, 后, true], 记录在前: [null, 前, false], 都没有: [null, null, false] } as const;
    const 有 = ["合同", "作废合同", "金额格", "待确认回款", "发票", "无"] as const;
    const 格: { id: string; 要: boolean; 名: string }[] = [];
    const 造 = async (时: keyof typeof 时刻, 物: (typeof 有)[number], 财行: "无" | "待核" | "已核" | "平台") => {
      const [closedAt, 记, 算] = 时刻[时], 名 = `${时}·${物}·${财行}`;
      const p = await prisma.project.create({ data: { name: `编造格${名}`, customerId: 原.customerId, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", result: "异常状态", exceptionCategoryId: "void", closedAt, contractAmount: 物 === "金额格" ? 500 : 物 === "无" ? 0 : null } });
      const projectId = p.id;
      if (记) await prisma.projectNodeLog.create({ data: { projectId, userId: 销售.id, at: 记, toPhase: "订单", toNode: "生产备货", toResult: "异常状态" } });
      if (物 === "合同" || 物 === "作废合同") await prisma.entProjectContract.create({ data: { projectId, amount: 500, currency: "CNY", status: 物 === "合同" ? "生效" : "作废" } });
      if (物 === "待确认回款") await prisma.entProjectPayment.create({ data: { projectId, paidAt: 后, currency: "CNY", amount: 1 } });
      if (物 === "发票") await prisma.entProjectInvoice.create({ data: { projectId, currency: "CNY", amount: 1 } });
      if (财行 !== "无") await prisma.entProjectFinance.create({ data: { projectId, platformOrder: 财行 === "平台", cancelStatus: 财行 === "平台" ? null : 财行 } });
      格.push({ id: projectId, 名, 要: 算 && 物 !== "无" && 财行 !== "已核" && 财行 !== "平台" });
    };
    for (const 时 of Object.keys(时刻) as (keyof typeof 时刻)[]) for (const 物 of 有) await 造(时, 物, "无");
    for (const 财行 of ["待核", "已核", "平台"] as const) await 造("打开后", "合同", 财行);
    const 要 = 格.filter((x) => x.要).map((x) => x.id).sort();
    expect(要).toHaveLength(11);
    expect((await 待办()).sort()).toEqual(要);
    for (const x of 格) expect(!!(await 以(财务, () => 读退款卡(财务 as never, x.id)))?.取消?.能确认, x.名).toBe(x.要);
    expect(脚本数()).toEqual([要.length, 要.length]);
    // 打开前取消的老单：直接打确认动作也拒
    项目id = 格.find((x) => x.名 === "打开前·合同·无")!.id;
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: null }))).toEqual({ ok: false, error: 取消话.不用确认 });
    // 回收站里的：待办和两个脚本都不算
    await prisma.project.update({ where: { id: 要[0] }, data: { deletedAt: new Date(T0) } });
    expect((await 待办()).length).toBe(要.length - 1);
    expect(脚本数()).toEqual([要.length - 1, 要.length - 1]);
    // 没记过启用时间 = 一件都没有
    await prisma.setting.delete({ where: { key: "enterprise.finance_board_since" } });
    invalidateSettingsCache();
    expect(await 待办()).toEqual([]);
    expect(脚本数()).toEqual([0, 0]);
  });
  it("确认后、改回进行中后都从待办消失", async () => {
    await 取消项目();
    expect(await 待办()).toEqual([项目id]);
    await 以(财务, () => 动.确认取消Action(项目id, { keep: null }));
    expect(await 待办()).toEqual([]);
    await 以(销售, () => 改项目节点(项目id, { phase: "订单", node: "生产备货", result: null }));
    expect(await 待办()).toEqual([]);
    await 取消项目();
    expect(await 待办()).toEqual([项目id]);
    await 以(销售, () => 改项目节点(项目id, { phase: "订单", node: "生产备货", result: null }));
    expect(await 待办()).toEqual([]);
  });
});

describe("取消确认后付款阶段跟着调", () => {
  const 各段 = async () => (await prisma.entPaymentStage.findMany({ where: { projectId: 项目id, voidedAt: null } })).reduce((n, s) => n + Math.round((s.amount ?? 0) * 100), 0);
  const 预收 = () => 以(财务, async () => (await 读财务总览(财务 as never))!.预收);
  it.each([
    ["全退", null, 600, 600],
    ["留下一部分、还没收够", 800, 600, 0],
    ["已收多于留下的", 200, 600, 400],
  ])("%s", async (_名, keep, 收, 多) => {
    expect(await 以(销售, () => 存付款阶段(销售, 项目id, [{ name: "首款", amount: 600 }, { name: "尾款", amount: 400 }], { 现在: new Date(T0) }))).toEqual({ ok: true });
    await 确认(收);
    await 取消项目();
    expect(await 各段()).toBe(100000);
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep }))).toEqual({ ok: true });
    expect(await 各段()).toBe((keep ?? 0) * 100);
    expect(await 预收()).toBe(多);
    expect((await 卡(销售))!.可退.map((r) => r.max)).toEqual(多 ? [多] : []);
  });
});

describe("留下金额上限", () => {
  it("结算确认过的按结算金额", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 700, settleCurrency: "CNY", settleStatus: "已确认" } });
    await 取消项目();
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: 701 }))).toEqual({ ok: false, error: 取消话.超了 });
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: 700 }))).toEqual({ ok: true });
  });
});

describe("总开关关着", () => {
  it("卡不画、动作全拒、什么都不写", async () => {
    const p = await 确认(1300);
    await 取消项目();
    await 开(false);
    expect(await 卡(财务)).toBeNull();
    expect(await 登记(销售, p, 10)).toEqual({ ok: false, error: 退款话.关着 });
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: null }))).toEqual({ ok: false, error: 退款话.关着 });
    expect(await 单们()).toHaveLength(0);
    expect(await prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } })).toBeNull();
  });
});
