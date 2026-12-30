/**
 * 界面-05 退款和普通单取消：逐角色、超额、并发、应收实收、关着照旧。数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", async (原) => ({ ...(await 原<object>()), useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { 推进卡提示 } from "@/lib/agent/project-node-hints";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认回款 } from "@/packs/finance/lib/proof-db";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 付款情况 } from "@/packs/finance/lib/board/stage-view-db";
import { 读应收 } from "@/packs/finance/lib/board/stage-receivable";
import { 退款话 } from "@/packs/finance/lib/board/refund-db";
import { 登记话 } from "@/packs/finance/lib/board/refund-new";
import { 取消话 } from "@/packs/finance/lib/board/cancel-db";
import { 读退款卡 } from "@/packs/finance/lib/board/refund-card";
import { 读财务挂载 } from "@/packs/finance/ui/projects/id/finance/load";
import { 列已退 } from "@/packs/finance/lib/payment-db";
import { execFileSync } from "node:child_process";
import { 读财务待办 } from "@/packs/finance/lib/board/board-todo";
import { 读财务总览 } from "@/packs/finance/lib/board/board-sum";
import { 存付款阶段 } from "@/packs/finance/lib/board/stage-db";
import * as 动 from "@/packs/finance/ui/projects/id/finance/refund-actions";
import { 改项目节点 } from "@/app/(app)/projects/actions";
import { 读财务数据 } from "@/packs/finance/lib/finance-required-db";
import { 结清还差, 回款收齐判, 缺项叫法 } from "@/packs/finance/lib/finance-required";
import { 算回款 } from "@/lib/project/review-extras";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { 复盘概况排 } from "@/packs/board/ui/overview/ReviewSummary";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { query_records说明, TOOLS } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 历史分析来源 } from "@/lib/project/system-created";
import dayjs from "dayjs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import RefundCard from "@/packs/finance/ui/projects/id/finance/RefundCard";
import ProjectProposalFields from "@/components/ProjectProposalFields";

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

describe("同款退款先问照记（T-1310）", () => {
  const 照记 = (u: 人, paymentId: string, amount: number, ids: string[]) => 以(u, () => 动.发起退款Action(项目id, { paymentId, amount, currency: "CNY", reason: "客户多付了", 照记: ids }));
  const 问了 = { ok: false, 同款: { ids: [expect.any(String)] } };

  it("同一到账同金额有一张在等：先问，带着看过的单号才存；看过之后又多一张再问", async () => {
    const p = await 确认(1300);
    expect(await 登记(销售, p, 100)).toEqual({ ok: true });
    const r = await 登记(财务, p, 100) as { ok: boolean; error: string; 同款: { ids: string[] } };
    expect(r).toMatchObject(问了);
    expect(r.error).toContain("测试s1");
    expect(await 单们()).toHaveLength(1);
    expect(await 照记(财务, p, 100, r.同款.ids)).toEqual({ ok: true });
    expect(await 照记(财务, p, 100, r.同款.ids)).toMatchObject({ ok: false, 同款: { ids: [r.同款.ids[0], expect.any(String)] } });
    expect(await 单们()).toHaveLength(2);
  });
  it("金额不同直接存", async () => {
    const p = await 确认(1300);
    expect(await 登记(销售, p, 100)).toEqual({ ok: true });
    expect(await 登记(销售, p, 99)).toEqual({ ok: true });
  });
  it.each(["已撤回", "已退回", "已确认"])("前一张%s：不多问", async (状态) => {
    const p = await 确认(1300);
    expect(await 登记(销售, p, 100)).toEqual({ ok: true });
    await prisma.entRefund.updateMany({ where: { projectId: 项目id }, data: { status: 状态 } });
    expect(await 登记(销售, p, 100)).toEqual({ ok: true });
  });
  it("手快连点两次只进一张", async () => {
    const p = await 确认(1300);
    const r = await 以(销售, () => Promise.all([1, 2].map(() => 动.发起退款Action(项目id, { paymentId: p, amount: 100, currency: "CNY", reason: "客户多付了" }))));
    expect(r.filter((x) => x.ok)).toHaveLength(1);
    expect(await 单们()).toHaveLength(1);
  });
  it("两笔到账共用一份多收，换另一笔点：说已有单在等", async () => {
    const a = await 确认(1100), b = await 确认(100);
    // 多收 200：单挂在 a 上，b 还点得动的只剩不够的那部分
    expect(await 登记(销售, a, 150)).toEqual({ ok: true });
    expect(await 登记(销售, b, 100)).toEqual({ ok: false, error: 登记话.别单在等 });
    expect(await 单们()).toHaveLength(1);
  });
  it("看不到金额的人：提示里不露金额", async () => {
    const p = await 确认(1300);
    expect(await 登记(销售, p, 100)).toEqual({ ok: true });
    const r = await 登记(别人, p, 100);
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toMatch(/100|同款/);
  });
});

describe("登记退款", () => {
  it("已经有一张在等确认、旧页再点：说登记过了；金额真超了照旧（T-1300）", async () => {
    const p = await 确认(1300);
    expect(await 登记(销售, p, 300)).toEqual({ ok: true });
    for (const 谁 of [销售, 财务]) expect(await 登记(谁, p, 300)).toEqual({ ok: false, error: 登记话.登记过 });
    expect(await 登记(销售, p, 100)).toEqual({ ok: false, error: 登记话.登记过 });
    expect(await 登记(销售, p, 301)).toEqual({ ok: false, error: 登记话.超了 });
    expect(await 单们()).toHaveLength(1);
  });
  it("负责人、财务、系统管理员能登记，别的销售不能；只能退多收的部分", async () => {
    const p = await 确认(1300);
    expect(await 登记(别人, p, 10)).toMatchObject({ ok: false });
    expect(await 登记(销售, p, 100)).toEqual({ ok: true });
    expect(await 登记(财务, p, 99)).toEqual({ ok: true });
    // 多收 300，已经占了 199
    expect(await 登记(管, p, 102)).toEqual({ ok: false, error: 登记话.超了 });
    expect(await 登记(管, p, 101)).toEqual({ ok: true });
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
  it("项目页要减的退款：只算已确认的，撤回的不算，财务板块关着一笔都不给", async () => {
    const p = await 确认(1300);
    await 登记(销售, p, 200);
    await 登记(销售, p, 100);
    const [甲, 乙] = await 单们();
    expect(await 列已退(项目id)).toEqual([]);
    expect(await 以(财务, () => 动.确认退款(甲.id))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 动.撤回退款Action(乙.id))).toMatchObject({ ok: true });
    expect(await 列已退(项目id)).toEqual([{ paymentId: p, currency: "CNY", amount: 200 }]);
    await 开(false);
    expect(await 列已退(项目id)).toEqual([]);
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
  it("留下填 0 就存 0、卡上写「约定一分不留」；清掉才是「没约定留下金额」", async () => {
    await 取消项目();
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: 0, 清掉: true }))).toEqual({ ok: true });
    const 画 = async () => renderToStaticMarkup(createElement(RefundCard, { projectId: 项目id, 数据: (await 卡(财务))! }));
    expect(await prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } })).toMatchObject({ cancelKeepAmount: 0, cancelKeepCurrency: "CNY" });
    expect(await 画()).toContain("订单已取消 · 约定一分不留");
    expect(await 应收()).toBe(0);
    expect(await 以(财务, () => 动.改留下金额Action(项目id, { keep: null, 清掉: true, 看到留下: 0 }))).toEqual({ ok: true });
    expect(await 画()).toContain("订单已取消 · 没约定留下金额");
  });
  it("没约定就空着 = 应收 0；平台单拒", async () => {
    await 取消项目();
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: null }))).toEqual({ ok: true });
    expect(await 应收()).toBe(0);
    await prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { platformOrder: true } });
    expect(await 以(财务, () => 动.改留下金额Action(项目id, { keep: 1 }))).toEqual({ ok: false, error: 取消话.平台单 });
  });
});

describe("终止进程框那句话给不给（T-1295）", () => {
  it("没发出的批数：待备货到已安排、不同意都算，已发货、已签收、已取消不算；0 批不带（T-1526）", async () => {
    const 批 = async () => 以(销售, async () => (await 读财务挂载({ me: 销售 as never, 规则: {} as never, org: null as never, p: await prisma.project.findUniqueOrThrow({ where: { id: 项目id } }) as never })).财务板块?.没发批数);
    expect(await 批()).toBeUndefined();
    for (const [i, status] of ["已发货", "已签收", "已取消"].entries()) await prisma.entShipment.create({ data: { projectId: 项目id, seq: i + 1, status, requestedById: 销售.id } });
    expect(await 批()).toBeUndefined();
    await prisma.entShipment.create({ data: { projectId: 项目id, seq: 4, status: "待放行", requestedById: 销售.id } });
    // 一单同时只有一批没发完（库里唯一索引），逐个状态换着看
    for (const status of ["待备货", "已备好", "已放行", "已安排", "不同意"]) {
      await prisma.entShipment.updateMany({ where: { projectId: 项目id, seq: 4 }, data: { status } });
      expect(await 批(), status).toBe(1);
    }
    // X³ 推进卡同一个数：选纠纷取消、作废才写；换到没有货的项目要盖掉
    const 类 = [{ id: "dispute-cancel", name: "纠纷取消" }, { id: "void", name: "作废" }, { id: "stalled", name: "项目停滞" }];
    const 项 = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
    const 示 = await 推进卡提示([{ p: 项 as never, 认: { ok: true, 到: { result: "异常状态" } } }], 类);
    expect(示.财务(项目id)).toMatchObject({ 叫停类别: ["纠纷取消", "作废"], 叫停批数: 1 });
    expect(示.财务("别的单")).toMatchObject({ 叫停类别: [], 叫停批数: 0 });
    for (const c of 类) await prisma.projectExceptionCategory.upsert({ where: { id: c.id }, update: {}, create: c });
    // 停在别的异常类别再改成取消：照样叫停，照样写；已经取消着的不写
    await prisma.project.update({ where: { id: 项目id }, data: { result: "异常状态", exceptionCategoryId: "stalled" } });
    expect(await 批()).toBe(1);
    await prisma.project.update({ where: { id: 项目id }, data: { exceptionCategoryId: "void" } });
    expect(await 批()).toBeUndefined();
  });
  const 要核 = async () => 以(销售, async () => (await 读财务挂载({ me: 销售 as never, 规则: {} as never, org: null as never, p: await prisma.project.findUniqueOrThrow({ where: { id: 项目id } }) as never })).财务板块?.取消要核);
  it("有合同或有过钱、平台单给；什么都没有、核过了、板块关着不给", async () => {
    expect(await 要核()).toBe(true);
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: null } });
    expect(await 要核()).toBeUndefined();
    await 到账(1);
    expect(await 要核()).toBe(true);
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, cancelStatus: "已核" } });
    expect(await 要核()).toBeUndefined();
    await prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { cancelStatus: null, platformOrder: true } });
    await prisma.entProjectPayment.deleteMany({ where: { projectId: 项目id } });
    expect(await 要核()).toBe(true);
    await 开(false);
    expect(await 要核()).toBeUndefined();
  });
});

describe("X³ 确认卡那句话和项目页同一个判断（T-1300）", () => {
  const 句 = "留下多少由财务确认，确认后应收按留下的算。";
  const 出卡 = async (类: string) => {
    for (const [id, name] of [["dispute-cancel", "纠纷取消"], ["stalled", "项目停滞"], ["void", "作废"]]) await prisma.projectExceptionCategory.upsert({ where: { id }, update: {}, create: { id, name, sort: 0 } });
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
    const c = { userId: 销售.id, userName: 销售.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] as ({ 异常类别: string } & Record<string, unknown>)[] };
    await 以(销售, () => TOOLS.find((t) => t.name === "propose_project_node")!.run({ project: "编造订单一", projectId: 项目id, 目标: "异常状态", 异常类别: 类, reason: "客户不要了" }, c as never));
    expect(c.proposals).toHaveLength(1);
    return renderToStaticMarkup(createElement(ProjectProposalFields, { draft: c.proposals[0] as never, setDraft: () => {} }));
  };
  it.each([["纠纷取消", true], ["作废", true], ["项目停滞", false]] as const)("要财务确认的单选%s：带不带 = %s", async (类, 带) => {
    expect((await 出卡(类)).includes(句)).toBe(带);
  });
  it("核过了、板块关着：不带", async () => {
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, cancelStatus: "已核" } });
    expect(await 出卡("作废")).not.toContain(句);
    await prisma.entProjectFinance.delete({ where: { projectId: 项目id } });
    await 开(false);
    expect(await 出卡("作废")).not.toContain(句);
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
    // T-1441 / T-1442：平台那一格在待办里（点开办在平台单卡）、两个开关脚本也一起数，不看启用时间；退款卡只算普通单
    const 平台格 = 格.find((x) => x.名.endsWith("·平台"))!.id;
    expect((await 待办()).sort()).toEqual([...要, 平台格].sort());
    for (const x of 格) expect(!!(await 以(财务, () => 读退款卡(财务 as never, x.id)))?.取消?.能确认, x.名).toBe(x.要);
    expect(脚本数()).toEqual([要.length + 1, 要.length + 1]);
    // 打开前取消的老单：直接打确认动作也拒
    项目id = 格.find((x) => x.名 === "打开前·合同·无")!.id;
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: null }))).toEqual({ ok: false, error: 取消话.不用确认 });
    // 回收站里的：待办和两个脚本都不算
    await prisma.project.update({ where: { id: 要[0] }, data: { deletedAt: new Date(T0) } });
    expect((await 待办()).length).toBe(要.length - 1 + 1);
    expect(脚本数()).toEqual([要.length - 1 + 1, 要.length - 1 + 1]);
    // 没记过启用时间 = 普通单一件都没有，只剩平台那一格
    await prisma.setting.delete({ where: { key: "enterprise.finance_board_since" } });
    invalidateSettingsCache();
    expect(await 待办()).toEqual([平台格]);
    expect(脚本数()).toEqual([1, 1]);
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
    // 登记退款要认得出是哪一笔：带上那笔原来到了多少
    expect((await 卡(销售))!.可退.map((r) => r.到账额)).toEqual(多 ? [收] : []);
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

/* 退款口径：数据页已回款、回款收齐、项目页下发、X³ 说明 */
const 退 = (paymentId: string, amount: number, 多: object = {}) =>
  prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId, amount, currency: "CNY", status: "已确认", byUserId: 销售.id, ...多 } });

describe("数据页已回款减退款", () => {
  const 概 = () => 以(管, async () => (await 复盘概况of(undefined, 管 as never, "CNY")).概况);
  const 注 = (数: Awaited<ReturnType<typeof 概>>, k: string) =>
    (复盘概况排({ 数, 本位币: "CNY" }) as unknown as { props: { 格们: { k: string; 注: string }[] } }).props.格们.find((g) => g.k === k)!.注;
  it("已确认的才减、撤销后加回来；待回款不动；悬停写明", async () => {
    const p = await 确认(600);
    expect(await 概()).toMatchObject({ 已回款: 600, 待回款: 400 });
    const r = await 退(p, 200, { status: "待确认" });
    expect((await 概()).已回款).toBe(600);
    await prisma.entRefund.update({ where: { id: r.id }, data: { status: "已确认" } });
    const 后 = await 概();
    expect(后).toMatchObject({ 已回款: 400, 待回款: 400, 减了退款: true });
    expect(注(后, "已回款")).toContain("已减退款");
    expect(注(后, "待回款")).toContain("退款不加回来");
    await prisma.entRefund.update({ where: { id: r.id }, data: { status: "待确认" } });
    const 回 = await 概();
    expect(回.已回款).toBe(600);
    expect(注(回, "已回款")).not.toContain("退款");
  });
  const 问 = (u: 人, args: Record<string, unknown> = {}) => 以(u, () => TOOLS.find((t) => t.name === "query_records")!.run({ 表: "项目回款", ...args }, { userId: u.id, userName: u.name, b: { ...DEFAULT_BUSINESS, projectMode: true }, recordOffset: 0, proposals: [] } as never));
  type 答 = { 回款合计?: Record<string, unknown>; 退款明细?: Record<string, unknown>[] };
  it("X³ 查项目回款：合计和数据页已回款同一个数，写已减退款，退款另起一行；没退款不写", async () => {
    const p = await 确认(600);
    const 前 = (await 问(管)).data as 答;
    expect(前.回款合计).toMatchObject({ 已回款: "¥ 600" });
    expect(前.回款合计).not.toHaveProperty("已减退款"); expect(前).not.toHaveProperty("退款明细");
    await 退(p, 200);
    for (const 人 of [管, 财务, 销售]) {
      const d = (await 问(人)).data as 答;
      expect(d.回款合计).toMatchObject({ 到账合计: "¥ 600", 退款合计: "¥ 200", 净回款: "¥ 400" }); expect(d.回款合计!.说明).toContain("不要再减");
      expect(d.退款明细).toEqual([expect.objectContaining({ 记录: "退款", 所属项目: "编造订单一", 退款金额: 200 })]);
    }
    expect((await 概()).已回款).toBe(400);
    expect(((await 问(管, { 只计数: true })).data as 答).回款合计).toMatchObject({ 净回款: "¥ 400" });
    // 按项目名筛：走关联查得到；条件里直接写项目名称也认（T-1227）
    const 按名 = (await 问(管, { 关联: { 路径: "项目回款.项目", 条件: [{ 字段: "项目名称", 运算: "包含", 值: "编造订单一" }] } })).data as 答 & { 总数: number };
    expect(按名.总数).toBe(1); expect(按名.回款合计).toMatchObject({ 净回款: "¥ 400" });
    const 直写 = (await 问(管, { 条件: [{ 字段: "项目名称", 运算: "包含", 值: "编造订单一" }] })).data as 答 & { 总数: number };
    expect(直写.总数).toBe(1); expect(直写.回款合计).toMatchObject({ 净回款: "¥ 400" });
    // 看不到金额的人：合计、退款都不给
    // 市场只靠「自己建的」看到项目：看得到页面、看不到钱
    await prisma.project.update({ where: { id: 项目id }, data: { creatorId: 别人.id } });
    await prisma.entMember.update({ where: { userId: 别人.id }, data: { bizRole: "marketing_mgr" } });
    invalidateSettingsCache(); 忘掉企业版范围();
    const 外 = (await 问(别人)).data as 答 & { 总数?: number };
    expect(外.总数).toBe(0);
    expect(外.回款合计).toMatchObject({ 已回款: "¥ 0" });
    expect(外).not.toHaveProperty("退款明细");
  });
  it("X³：历史分析来源、不在公海的项目上记的回款，明细、笔数、合计都和数据页一致", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { source: 历史分析来源 } });
    await 确认(600);
    expect((await 概()).已回款).toBe(600);
    const d = (await 问(管)).data as 答 & { 总数: number; 结果: unknown[] };
    expect(d.回款合计).toMatchObject({ 已回款: "¥ 600" });
    expect(d.总数).toBe(1); expect(d.结果).toHaveLength(1);
  });
  it("X³：公海项目上的回款明细逐笔标「不计入合计」，合计里不含它", async () => {
    await 确认(600);
    const 原 = await prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
    const 海 = await prisma.project.create({ data: { name: "编造公海单", customerId: 原.customerId, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", pooledAt: new Date(T0) } });
    await prisma.entProjectPayment.create({ data: { projectId: 海.id, paidAt: new Date(T0), currency: "CNY", amount: 300, userId: 销售.id } });
    const d = (await 问(管)).data as 答 & { 结果: Record<string, unknown>[] };
    expect(d.回款合计).toMatchObject({ 已回款: "¥ 600" });
    expect(d.结果.map((r) => r.计入合计).sort()).toEqual(["不计入合计", undefined]);
  });
  it("X³ 按回款日筛：跨月退款跟着原到账走，口径写明", async () => {
    const p = await 确认(600);
    const 退日 = new Date(T0 + 45 * 天);
    await 退(p, 200, { refundedAt: 退日, confirmedAt: 退日 });
    const 段 = (a: number, b: number) => ({ 条件: [{ 字段: "回款日期", 运算: "不早于", 值: dayjs(T0 + a * 天).format("YYYY-MM-DD") }, { 字段: "回款日期", 运算: "不晚于", 值: dayjs(T0 + b * 天).format("YYYY-MM-DD") }] });
    const 到账月 = (await 问(管, 段(-1, 1))).data as 答;
    expect(到账月.回款合计).toMatchObject({ 净回款: "¥ 400", 口径: expect.stringContaining("退款算在原来到账的那天，不算在退款那天") });
    expect(((await 问(管)).data as 答).回款合计!.口径).not.toContain("退款算在原来到账"); // 没按回款日期问：不带这句
    const 退款月 = (await 问(管, 段(40, 50))).data as 答;
    expect(退款月.回款合计).toMatchObject({ 已回款: "¥ 0", 口径: expect.stringContaining("以前到账、这段时间才退的，这里没减") });
    expect(退款月).not.toHaveProperty("退款明细");
    // 到账 0 条：另给固定话（run.ts 顶掉通用的 0 条话），只讲口径，不带笔数金额；有到账、没按日期问的不给
    expect((退款月 as { 没有到账?: string }).没有到账).toContain("退款算在原来到账的那天，不算在退款那天");
    expect((退款月 as { 没有到账?: string }).没有到账).not.toMatch(/有退款|\d/);
    expect(到账月).not.toHaveProperty("没有到账");
    await 开(false);
    expect((await 问(管, 段(40, 50))).data).not.toHaveProperty("没有到账");
  });
  it("X³ 按回款日筛：外币到账下个月才退，按原到账汇率在到账月减掉", async () => {
    await 写能力开关("payment-fx", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    const u = (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "USD", amount: 100, fxRate: 7, userId: 销售.id } })).id;
    await prisma.entProjectPayment.update({ where: { id: u }, data: { confirmedAt: new Date(T0) } });
    await 退(u, 10, { currency: "USD", refundedAt: new Date(T0 + 45 * 天) });
    const 段 = (a: number, b: number) => ({ 条件: [{ 字段: "回款日期", 运算: "不早于", 值: dayjs(T0 + a * 天).format("YYYY-MM-DD") }, { 字段: "回款日期", 运算: "不晚于", 值: dayjs(T0 + b * 天).format("YYYY-MM-DD") }] });
    expect(((await 问(管, 段(-1, 1))).data as 答).回款合计).toMatchObject({ 净回款: "¥ 630" });
    expect(((await 问(管, 段(40, 50))).data as 答).回款合计).toMatchObject({ 已回款: "¥ 0" });
  });
  it("X³：外币退款没折算的，说明有几笔没减", async () => {
    const u = (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "USD", amount: 100, userId: 销售.id } })).id;
    await 确认(600);
    await 退(u, 10, { currency: "USD" });
    const d = (await 问(管)).data as 答 & { 结果: Record<string, unknown>[] };
    expect(d.回款合计).toMatchObject({ 已回款: "¥ 600", 口径: expect.stringContaining("另有 1 笔外币退款没折算、没减") });
    expect(d.结果.map((r) => r.计入合计).sort()).toEqual(["外币没折算，不计入合计", undefined]);
    expect(d.回款合计!.口径).not.toContain("公海项目");
  });
  it("财务板块关着照旧；纠纷取消全退不变回待回款", async () => {
    const p = await 确认(1000);
    await 退(p, 1000, { kind: "取消订单" });
    expect(await 概()).toMatchObject({ 已回款: 0, 待回款: 0 });
    await 开(false);
    const 关 = await 概();
    expect(关).toMatchObject({ 已回款: 1000, 待回款: 0 });
    expect(关).not.toHaveProperty("减了退款");
  });
  it("外币按原到账那笔的汇率减；没折进去的不减", () => {
    const 行 = [{ contractAmount: 1000, contractCurrency: "CNY", result: null,
      entPayments: [{ id: "u", currency: "USD", amount: 100, fxRate: 7 }, { id: "n", currency: "USD", amount: 50, fxRate: null }],
      entRefunds: [{ paymentId: "u|转抵", currency: "USD", amount: 10 }, { paymentId: "n", currency: "USD", amount: 5 }] }];
    expect(算回款(行, "CNY", true)).toMatchObject({ 已回款: 630, 待回款: 300 });
    expect(算回款(行, "CNY")).toMatchObject({ 已回款: 0 });
  });
});

describe("回款收齐按减掉退款后的数判", () => {
  const 数据 = async () => 读财务数据(prisma as never, await prisma.project.findUniqueOrThrow({ where: { id: 项目id } }));
  const 缺收 = async () => 结清还差(await 数据()).includes(缺项叫法.回款收齐);
  const 加合同 = (contractAmount: number) => prisma.project.update({ where: { id: 项目id }, data: { contractAmount } });
  it("退完合同又加钱：净收不够 = 没收齐；撤销退款后又算齐；板块关着照毛额", async () => {
    const p = await 确认(1300);
    const r = await 退(p, 300);
    expect(await 缺收()).toBe(false);
    await 加合同(1200);
    expect(await 缺收()).toBe(true);
    await prisma.entRefund.update({ where: { id: r.id }, data: { status: "待确认" } });
    expect(await 缺收()).toBe(false);
    await prisma.entRefund.update({ where: { id: r.id }, data: { status: "已确认" } });
    await 开(false);
    expect(await 缺收()).toBe(false);
    expect(await 数据()).not.toHaveProperty("已退");
  });
  it("全退、取消订单退款、记过取消、纠纷取消结局：都按净收到的判", async () => {
    const p = await 确认(1300);
    const r = await 退(p, 1300);
    expect(await 缺收()).toBe(true);
    await prisma.entRefund.update({ where: { id: r.id }, data: { amount: 500, kind: "取消订单" } });
    expect(await 缺收()).toBe(true);
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, cancelStatus: "待核" } });
    expect(await 缺收()).toBe(true);
    await prisma.entProjectFinance.delete({ where: { projectId: 项目id } });
    await 取消项目();
    expect(await 缺收()).toBe(true);
    await prisma.entRefund.update({ where: { id: r.id }, data: { amount: 300 } });
    expect(await 缺收()).toBe(false); // 退完还够合同金额
  });
  it("取消退过钱：直接结清、改回进行中，都要重新收够才算齐", async () => {
    const p = await 确认(1000);
    await 取消项目();
    expect(await 以(财务, () => 动.确认取消Action(项目id, { keep: null }))).toEqual({ ok: true });
    expect(await 登记(销售, p, 1000)).toEqual({ ok: true });
    await 以(财务, async () => 动.确认退款((await 单们())[0].id));
    expect((await 单们())[0]).toMatchObject({ kind: "取消订单", status: "已确认" });
    expect(await 缺收()).toBe(true); // 还没改回，直接点交付结清
    await 以(销售, () => 改项目节点(项目id, { phase: "订单", node: "生产备货", result: null }));
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).result).toBeNull();
    expect(await 缺收()).toBe(true);
    await 确认(400);
    expect(await 缺收()).toBe(true);
    await 确认(600);
    expect(await 缺收()).toBe(false);
  });
  it("退光的外币行不再要求折算", () => {
    const d = { 回款们: [{ id: "u", amount: 100, currency: "USD", confirmed: true }, { id: "c", amount: 1000, currency: "CNY", confirmed: true }],
      结算: { 状态: null, 金额: null, 币种: null }, 合同: { 数: 1000, 币: "CNY" }, 已退: [{ paymentId: "u", currency: "USD", amount: 100 }] };
    expect(回款收齐判(d)).toEqual({ 齐: true });
  });
});

describe("项目页下发「回款已退」", () => {
  const 载 = async (u: 人) => (await 以(u, () => 读项目详情(u as never, 项目id))) as unknown as { 回款们?: unknown[]; 回款已退?: unknown[] } | null;
  const 摊 = (x: unknown) => JSON.parse(JSON.stringify(x ?? null));
  const 找 = (o: unknown): { 回款们?: unknown; 回款已退?: unknown } => 摊(o).props.p;
  it("确认后带出来；看不到金额的人、板块关着、撤销确认后都不带", async () => {
    // 市场成员只靠「自己建的」看到项目：看得到页面、看不到钱
    await prisma.project.update({ where: { id: 项目id }, data: { creatorId: 别人.id } });
    await prisma.entMember.update({ where: { userId: 别人.id }, data: { bizRole: "marketing_mgr" } });
    invalidateSettingsCache(); 忘掉企业版范围();
    const p = await 确认(1300);
    const r = await 退(p, 300);
    expect(找(await 载(销售)).回款已退).toEqual([{ paymentId: p, currency: "CNY", amount: 300 }]);
    const 看不到 = await 载(别人);
    expect(看不到).not.toBeNull();
    expect(找(看不到)).not.toHaveProperty("回款们");
    expect(找(看不到)).not.toHaveProperty("回款已退");
    await 开(false);
    expect(找(await 载(销售)).回款们).toBeTruthy();
    expect(找(await 载(销售))).not.toHaveProperty("回款已退");
    await 开(true);
    expect(await 以(管, () => 动.撤销退款确认(r.id, "登记错了要重来"))).toMatchObject({ ok: true });
    expect(找(await 载(销售))).not.toHaveProperty("回款已退");
  });
});

it("X³ 查「项目回款」的说明写合计已减退款；板块关着不写", async () => {
  expect(query_records说明(true)).toContain("已减掉已确认的退款");
  await 开(false);
  expect(query_records说明(true)).not.toContain("已减掉已确认的退款");
});
