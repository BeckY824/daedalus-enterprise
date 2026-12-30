/**
 * T-0573 推进必填加财务项两步（Even E-1424 / E-1435，我方 E-1436）：
 *   一、纯规则（含回款收齐 99.9% / 100% 边界）
 *   二、开关关着（c2 现状）：不拦、不显示、不提醒、不读库
 *   三、首款到账：财务确认前拦、确认后过；提醒财务名单里的人（同一缺项只一次）；销售看到在等谁
 *   四、交付结清：结算确认 / 已开票 / 回款收齐，缺哪项拦哪项
 *   五、已过节点不回拦；两人先后操作以库里当下的为准（撤销确认后再拦）
 * 测试数据都是编的；不依赖今天的日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 默认组织规则, type 组织规则 } from "@/lib/project/org-rules";
import { 改节点 } from "@/lib/project/db";
import { 确认回款, 撤销回款确认 } from "@/packs/finance/lib/proof-db";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 首款还差, 结清还差, 回款收齐了, 财务拦话, 是首款节点, type 财务数据 } from "@/packs/finance/lib/finance-required";
import { 页面财务等待 } from "@/packs/finance/lib/finance-required-db";
import { 看板推进预检 } from "@/app/(app)/projects/actions";
import { 两道拦键 } from "@/packs/finance/lib/board/settings";
import { 权限组织 } from "@/lib/enterprise/org";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人;
let 客户: string;
const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (凭证: boolean) => { await 写能力开关("finance-mgmt", 凭证); await 写能力开关("finance-proof", 凭证); await 写能力开关("invoice-by-amount", 凭证); };
const 汇率 = (v: boolean) => 写能力开关("payment-fx", v);
const 推进规则: 组织规则 = { ...默认组织规则, 节点推进: { 开: true, 必填: { 生产备货: ["备货状态"] }, 生效于: null, 范围: "全部" } };
const T0 = 1_900_000_000_000;

async function 建项目(补: Record<string, unknown>) {
  return prisma.project.create({ data: { name: "编造项目甲", customerId: 客户, ownerId: 销售.id, creatorId: 销售.id, amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY", ...补 } as never });
}
const 首款项目 = () => 建项目({ phase: "商机", node: "首款到账", signDate: new Date(T0) });
const 回款 = async (projectId: string, amount = 50000) => (await prisma.entProjectPayment.create({ data: { projectId, paidAt: new Date(T0), currency: "CNY", amount, userId: 销售.id } })).id;
const 推首款 = (id: string) => 以(销售, () => 改节点(销售, id, { phase: "订单", node: "生产备货", result: null }));
const 点结清 = (id: string) => 以(销售, () => 改节点(销售, id, { phase: "订单", node: "尾款结算", result: "交付结清" }));
const 结清齐的项目 = (补: Record<string, unknown> = {}) => 建项目({ phase: "订单", node: "尾款结算", balanceSettled: true, acceptancePassed: true, settleStatus: "已确认", settleAmount: 120000, settleCurrency: "CNY", invoicedAmount: 120000, ...补 });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting("orgRules", 推进规则);
  客户 = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 数据 = (补: Partial<财务数据> = {}): 财务数据 => ({
  回款们: [{ amount: 120000, currency: "CNY", confirmed: true }], 结算: { 状态: "已确认", 金额: 120000, 币种: "CNY" }, 合同: { 数: 120000, 币: "CNY" }, 已开票: true, ...补,
});

describe("一、纯规则", () => {
  it("首款：没回款 / 回款都没确认 = 还差；至少一笔确认 = 齐（总控定 1：不要求全部）", () => {
    expect(首款还差({ 回款们: [] })).toEqual(["首款回款财务确认"]);
    expect(首款还差({ 回款们: [{ amount: 1, currency: "CNY", confirmed: false }] })).toEqual(["首款回款财务确认"]);
    expect(首款还差({ 回款们: [{ amount: 1, currency: "CNY", confirmed: true }, { amount: 1, currency: "CNY", confirmed: false }] })).toEqual([]);
    expect(首款还差({ 回款们: [{ amount: 1, currency: "CNY", confirmed: true }] })).toEqual([]);
  });
  it("回款收齐只算已确认的回款（总控定 2）：没确认的不计入合计；超收算收齐", () => {
    const 合 = { 结算: { 状态: null, 金额: null, 币种: null }, 合同: { 数: 100, 币: "CNY" } };
    expect(回款收齐了({ ...合, 回款们: [{ amount: 100, currency: "CNY", confirmed: false }] })).toBe(false);
    expect(回款收齐了({ ...合, 回款们: [{ amount: 60, currency: "CNY", confirmed: true }, { amount: 40, currency: "CNY", confirmed: false }] })).toBe(false);
    expect(回款收齐了({ ...合, 回款们: [{ amount: 60, currency: "CNY", confirmed: true }, { amount: 40, currency: "CNY", confirmed: true }] })).toBe(true);
    expect(回款收齐了({ ...合, 回款们: [{ amount: 150, currency: "CNY", confirmed: true }] })).toBe(true);
  });
  it("回款收齐边界：99.9% 没收齐、100% 收齐、超过也算；币种不同 / 没分母 = 没收齐", () => {
    const 回 = (n: number) => [{ amount: n, currency: "CNY", confirmed: true }];
    expect(回款收齐了(数据({ 回款们: 回(119880) }))).toBe(false); // 99.9%
    expect(回款收齐了(数据({ 回款们: 回(120000) }))).toBe(true);
    expect(回款收齐了(数据({ 回款们: 回(130000) }))).toBe(true);
    expect(回款收齐了(数据({ 回款们: [{ amount: 120000, currency: "USD", confirmed: true }] }))).toBe(false);
    expect(回款收齐了(数据({ 合同: { 数: null, 币: null }, 结算: { 状态: null, 金额: null, 币种: null } }))).toBe(false);
  });
  it("结清：缺哪项列哪项，顺序固定", () => {
    expect(结清还差(数据())).toEqual([]);
    expect(结清还差(数据({ 结算: { 状态: "待确认", 金额: 120000, 币种: "CNY" }, 已开票: false, 回款们: [] }))).toEqual(["结算财务确认", "已开票", "回款收齐"]);
    expect(结清还差(数据({ 已开票: false }))).toEqual(["已开票"]);
  });
  it("话里带缺项和在等谁；名单空时说清", () => {
    expect(财务拦话("首款到账", ["首款回款财务确认"], ["甲", "乙"])).toContain("已提醒财务名单里的甲、乙");
    expect(财务拦话("交付结清", ["已开票"], [])).toContain("财务名单里还没有人");
    expect(是首款节点("首款到账")).toBe(true);
    expect(是首款节点("首款支付")).toBe(true);
    expect(是首款节点("生产备货")).toBe(false);
  });
});

describe("二、开关关着（c2 现状）= 和改前一样", () => {
  it("首款没确认也能推；不提醒；页面没有等待", async () => {
    await 开(false);
    const p = await 首款项目(); await 回款(p.id);
    expect(await 推首款(p.id)).toMatchObject({ ok: true });
    expect(await prisma.entNotice.count({ where: { kind: "财务待办" } })).toBe(0);
    const q = await 首款项目();
    expect(await 页面财务等待(推进规则, await 权限组织(), { ...q, result: null })).toBeNull();
  });
  it("交付结清什么财务项都没有，只要两个勾就能点", async () => {
    await 开(false);
    const p = await 建项目({ phase: "订单", node: "尾款结算", balanceSettled: true, acceptancePassed: true });
    expect(await 点结清(p.id)).toMatchObject({ ok: true });
    expect(await prisma.entNotice.count({ where: { kind: "财务待办" } })).toBe(0);
  });
});

describe("三、首款到账", () => {
  it("没回款 / 回款没确认拦下，话里带在等谁，财务收到提醒，同一缺项只一条", async () => {
    await 开(true);
    const p = await 首款项目();
    const r1 = await 推首款(p.id);
    expect(r1).toMatchObject({ ok: false });
    expect((r1 as { error: string }).error).toContain("首款回款财务确认");
    expect((r1 as { error: string }).error).toContain("测试财务甲");
    const 回款id = await 回款(p.id);
    await 推首款(p.id); await 推首款(p.id); await 等通知推完();
    const 通知 = await prisma.entNotice.findMany({ where: { userId: 财务.id } });
    expect(通知.length).toBe(1);
    expect(通知[0].link).toBe(`/projects/${p.id}?card=project-payments-fold#project-payments-fold`);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).node).toBe("首款到账");
    expect(回款id).toBeTruthy();
  });
  it("财务确认后能推；系统管理员撤销确认后再被拦（以库里当下的为准）", async () => {
    await 开(true);
    const p = await 首款项目(); const id = await 回款(p.id);
    expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "later"))).toMatchObject({ ok: true });
    expect(await 以(管, () => 撤销回款确认(管, id, "测试撤销", new Date(T0)))).toMatchObject({ ok: true });
    expect(await 推首款(p.id)).toMatchObject({ ok: false });
    expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "later"))).toMatchObject({ ok: true });
    expect(await 推首款(p.id)).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).node).toBe("生产备货");
  });
  it("节点推进没开 = 不拦（它是推进必填的一部分）", async () => {
    await 开(true);
    await setSetting("orgRules", { ...默认组织规则 }); invalidateSettingsCache();
    const p = await 首款项目();
    expect(await 推首款(p.id)).toMatchObject({ ok: true });
  });
});

describe("四、交付结清", () => {
  it("三项都齐能点", async () => {
    await 开(true);
    const p = await 结清齐的项目(); const id = await 回款(p.id, 120000);
    await 以(财务, () => 确认回款(财务, id, new Date(T0), "later"));
    expect(await 点结清(p.id)).toMatchObject({ ok: true });
  });
  it("结算没确认、没开票、回款不足：一次列全，话里带在等谁", async () => {
    await 开(true);
    const p = await 结清齐的项目({ settleStatus: "待确认", invoicedAmount: null });
    await 回款(p.id, 119880);
    const r = (await 点结清(p.id)) as { ok: boolean; error: string };
    expect(r.ok).toBe(false);
    expect(r.error).toContain("结算财务确认、已开票、回款收齐");
    expect(r.error).toContain("测试财务甲");
  });
  it("改回进程框直接改到交付结清：只提醒时预检带回页面那句、不拦；照旧拦时和完成节点一样拦", async () => {
    await 开(true); await 写能力开关("finance-board", true);
    const p = await 结清齐的项目({ result: "异常状态" }); await 回款(p.id, 100);
    const 到 = { phase: "订单", node: "尾款结算", result: "交付结清" };
    await setSetting(两道拦键.交付结清, "提醒"); invalidateSettingsCache();
    const r = await 以(销售, () => 看板推进预检(p.id, 到, "改进程"));
    expect(r).toMatchObject({ ok: true, 提醒: expect.stringContaining("可以点交付结清，财务还差：回款收齐") });
    await setSetting(两道拦键.交付结清, "照旧拦"); invalidateSettingsCache();
    const 拦 = await 以(销售, () => 看板推进预检(p.id, 到, "改进程"));
    expect(拦).toMatchObject({ ok: false, error: expect.stringContaining("交付结清还差财务项：回款收齐") });
    // 真推同样拦住、项目不变
    const 前 = await prisma.project.findUniqueOrThrow({ where: { id: p.id } });
    expect(await 点结清(p.id)).toMatchObject({ ok: false, error: expect.stringContaining("交付结清还差财务项：回款收齐") });
    expect(await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).toEqual(前);
  });
  it("只缺回款收齐：补到 100% 就过（边界 119880 拦、120000 过）", async () => {
    await 开(true);
    const p = await 结清齐的项目();
    const a = await 回款(p.id, 119880); await 以(财务, () => 确认回款(财务, a, new Date(T0), "later"));
    expect(await 点结清(p.id)).toMatchObject({ ok: false });
    const b = await 回款(p.id, 120); // 还没确认：不计入
    expect(await 点结清(p.id)).toMatchObject({ ok: false });
    await 以(财务, () => 确认回款(财务, b, new Date(T0), "later"));
    expect(await 点结清(p.id)).toMatchObject({ ok: true });
  });
  it("作废的发票不算已开票；有效发票算", async () => {
    await 开(true);
    const p = await 结清齐的项目({ invoicedAmount: null }); const hk = await 回款(p.id, 120000); await 以(财务, () => 确认回款(财务, hk, new Date(T0), "later"));
    await prisma.entProjectInvoice.create({ data: { projectId: p.id, amount: 120000, currency: "CNY", invoiceNo: "N1", invoiceDate: new Date(T0), voidedAt: new Date(T0), createdById: 财务.id } as never });
    expect(await 点结清(p.id)).toMatchObject({ ok: false });
    await prisma.entProjectInvoice.create({ data: { projectId: p.id, amount: 120000, currency: "CNY", invoiceNo: "N2", invoiceDate: new Date(T0), createdById: 财务.id } as never });
    expect(await 点结清(p.id)).toMatchObject({ ok: true });
  });
});

describe("三补、总控定的口径（首款至少一笔、超收、导入不豁免、拖动预检同判）", () => {
  it("首款：两笔回款只确认一笔就能推", async () => {
    await 开(true);
    const p = await 首款项目(); const a = await 回款(p.id); await 回款(p.id, 100);
    await 以(财务, () => 确认回款(财务, a, new Date(T0), "later"));
    expect(await 推首款(p.id)).toMatchObject({ ok: true });
  });
  it("结清：超收（确认合计 > 分母）算收齐", async () => {
    await 开(true);
    const p = await 结清齐的项目(); const a = await 回款(p.id, 150000);
    await 以(财务, () => 确认回款(财务, a, new Date(T0), "later"));
    expect(await 点结清(p.id)).toMatchObject({ ok: true });
  });
  it("导入来的老订单不豁免：停在尾款结算、财务项没齐照样拦", async () => {
    await 开(true);
    const p = await 结清齐的项目();
    await prisma.entExternalRef.create({ data: { source: "测试源", entity: "opportunity", externalId: "ext-1", targetId: p.id, fingerprint: "f", written: "{}", raw: "{}" } });
    const r = (await 点结清(p.id)) as { ok: boolean; error?: string };
    expect(r.ok).toBe(false);
    expect(r.error).toContain("回款收齐");
  });
  it("看板拖动预检和改节点同一判断：缺财务项拖之前就回原因（带缺项、在等谁），不放行；补齐后放行；开关关着一字不变", async () => {
    await 开(true);
    const p = await 首款项目();
    const 预 = await 以(销售, () => 看板推进预检(p.id, { phase: "订单", node: "生产备货" })) as { ok: boolean; error?: string; 还差?: string[] };
    expect(预.ok).toBe(false);
    expect(预.error).toContain("首款回款财务确认");
    expect(预.error).toContain("测试财务甲");
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).node).toBe("首款到账");
    const a = await 回款(p.id); await 以(财务, () => 确认回款(财务, a, new Date(T0), "later"));
    expect(await 以(销售, () => 看板推进预检(p.id, { phase: "订单", node: "生产备货" }))).toMatchObject({ ok: true, 还差: [] });
    await 开(false);
    const q = await 首款项目();
    expect(await 以(销售, () => 看板推进预检(q.id, { phase: "订单", node: "生产备货" }))).toMatchObject({ ok: true, 还差: [] });
  });
});

describe("T-0755：项目页点「完成节点」/ 交付结清，弹确认框之前先预检", () => {
  it("首款：预检回的原因和改节点一样；拦截记录记页面交的入口（不写成看板拖动），财务只收一条提醒", async () => {
    await 开(true);
    const p = await 首款项目(); await 回款(p.id);
    const 预 = await 以(销售, () => 看板推进预检(p.id, { phase: "订单", node: "生产备货" }, "完成节点")) as { ok: boolean; error?: string };
    expect(预.ok).toBe(false);
    expect((await prisma.entRequiredBlock.findMany({ where: { projectId: p.id } })).map((x) => x.entry)).toEqual(["完成节点"]);
    const 推 = (await 推首款(p.id)) as { ok: boolean; error?: string };
    expect(推).toMatchObject({ ok: false, error: 预.error });
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { kind: "财务待办", userId: 财务.id } })).toBe(1);
  });
  it("交付结清：缺财务项回原因、项目不动；齐了 / 开关关着放行", async () => {
    const 到 = { phase: "订单", node: "尾款结算", result: "交付结清" };
    await 开(true);
    const p = await 结清齐的项目();
    const 预 = await 以(销售, () => 看板推进预检(p.id, 到, "改进程")) as { ok: boolean; error?: string };
    expect(预).toMatchObject({ ok: false });
    expect(预.error).toContain("交付结清还差财务项：回款收齐");
    expect(((await 点结清(p.id)) as { error?: string }).error).toBe(预.error);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).result).toBeNull();
    const a = await 回款(p.id, 120000); await 以(财务, () => 确认回款(财务, a, new Date(T0), "later"));
    expect(await 以(销售, () => 看板推进预检(p.id, 到, "改进程"))).toEqual({ ok: true, 还差: [] });
    await 开(false);
    const q = await 结清齐的项目();
    expect(await 以(销售, () => 看板推进预检(q.id, 到, "改进程"))).toEqual({ ok: true, 还差: [] });
  });
});

describe("T-0755 审后：预检和真推同样的先后、同样的话", () => {
  it("线索阶段 / 刚退回上一格的项目点交付结清：先说进程问题，财务一条提醒都不收、不记拦截", async () => {
    await 开(true);
    const 齐 = { balanceSettled: true, acceptancePassed: true };
    const 到 = { phase: "订单", node: "尾款结算", result: "交付结清" };
    for (const p of [await 建项目({ phase: "线索", node: "线索验证", ...齐 }), await 建项目({ phase: "订单", node: "物流运输", ...齐 })]) {
      const 预 = await 以(销售, () => 看板推进预检(p.id, 到, "改进程")) as { ok: boolean; error?: string };
      expect(预.ok, p.node).toBe(false);
      expect(预.error).not.toContain("财务项");
      expect(预.error).toBe(((await 点结清(p.id)) as { error?: string }).error);
    }
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { kind: "财务待办" } })).toBe(0);
    expect(await prisma.entRequiredBlock.count()).toBe(0);
  });
  it("缺必填：项目页预检回的话和真推一字不差（带「底价找谁填」）；看板那次不带话", async () => {
    await setSetting("orgRules", { ...推进规则, 节点推进: { ...推进规则.节点推进, 必填: { 首款到账: ["底价"] } } });
    invalidateSettingsCache();
    const p = await 首款项目(), 到 = { phase: "订单", node: "生产备货" };
    const 预 = await 以(销售, () => 看板推进预检(p.id, 到, "完成节点")) as { 还差?: string[]; 话?: string };
    expect(预.还差).toEqual(["底价"]);
    expect(预.话).toMatch(/^「首款到账」还差必填：底价；.+；补齐再推$/);
    expect(((await 推首款(p.id)) as { error?: string }).error).toBe(预.话);
    expect(await 以(销售, () => 看板推进预检(p.id, 到))).toEqual({ ok: true, 还差: ["底价"] });
  });
});

describe("三补二、审后修复（已开票口径、外币折人民币）", () => {
  const 外币回款 = (projectId: string, amount: number, fxRate: number | null) => prisma.entProjectPayment.create({ data: { projectId, paidAt: new Date(T0), currency: "USD", amount, userId: 销售.id, fxRate, confirmedAt: new Date(T0), confirmedById: 财务.id } as never });
  it("已开票：录过发票又全作废 = 未开，手填 > 0 也仍拦；从没录过发票才看手填", async () => {
    await 开(true);
    const p = await 结清齐的项目({ invoicedAmount: 120000 }); const hk = await 回款(p.id, 120000); await 以(财务, () => 确认回款(财务, hk, new Date(T0), "later"));
    await prisma.entProjectInvoice.create({ data: { projectId: p.id, amount: 120000, currency: "CNY", invoiceNo: "N1", invoiceDate: new Date(T0), voidedAt: new Date(T0), createdById: 财务.id } as never });
    const r = (await 点结清(p.id)) as { ok: boolean; error?: string };
    expect(r.ok).toBe(false);
    expect(r.error).toContain("已开票");
    const q = await 结清齐的项目({ invoicedAmount: 120000 }); const hk2 = await 回款(q.id, 120000); await 以(财务, () => 确认回款(财务, hk2, new Date(T0), "later"));
    expect(await 点结清(q.id)).toMatchObject({ ok: true });
  });
  it("外币回款折人民币比：USD 已确认对 CNY 结算，够额放行、不够拦", async () => {
    await 开(true); await 汇率(true);
    const p = await 结清齐的项目(); await 外币回款(p.id, 20000, 6.5); // 130000 >= 120000
    expect(await 点结清(p.id)).toMatchObject({ ok: true });
    const q = await 结清齐的项目(); await 外币回款(q.id, 10000, 6.5); // 65000
    const r = (await 点结清(q.id)) as { ok: boolean; error?: string };
    expect(r.ok).toBe(false);
    expect(r.error).toContain("回款收齐");
  });
  it("外币回款缺汇率（汇率开着）：已确认的历史回款缺率，写明撤销确认、补汇率后再确认，不是静默永远缺", async () => {
    await 开(true); await 汇率(true);
    const p = await 结清齐的项目(); await 外币回款(p.id, 20000, null);
    const r = (await 点结清(p.id)) as { ok: boolean; error?: string };
    expect(r.ok).toBe(false);
    expect(r.error).toContain("有一笔外币回款缺汇率，请系统管理员撤销确认，补汇率、财务再确认后即可推");
  });
  it("回款汇率关着：有旧率也不折算，话里是「打开回款汇率」不是「补汇率」", async () => {
    await 开(true); await 汇率(false);
    const p = await 结清齐的项目(); await 外币回款(p.id, 20000, 6.5); // 开着时 130000 够额；关着旧率忽略
    const r = (await 点结清(p.id)) as { ok: boolean; error?: string };
    expect(r.ok).toBe(false);
    expect(r.error).toContain("需系统管理员打开「回款汇率」");
    expect(r.error).not.toContain("补汇率");
  });
  it("回款汇率关着：分母外币、回款人民币，也不查赢单日汇率，话同上", async () => {
    await 开(true); await 汇率(false);
    const p = await 结清齐的项目({ settleCurrency: "USD", settleAmount: 1000, contractCurrency: "USD", contractAmount: 1000 });
    await prisma.entProjectFx.create({ data: { projectId: p.id, currency: "USD", rate: 7 } } as never).catch(() => null);
    await prisma.entProjectPayment.create({ data: { projectId: p.id, paidAt: new Date(T0), currency: "CNY", amount: 7000, userId: 销售.id, confirmedAt: new Date(T0), confirmedById: 财务.id } as never });
    const r = (await 点结清(p.id)) as { ok: boolean; error?: string };
    expect(r.ok).toBe(false);
    expect(r.error).toContain("需系统管理员打开「回款汇率」");
  });
  it("多合同含两个币种、没有已确认结算：币种不同判不出，按开关给话（开关两态都只提结算财务确认）", async () => {
    await 开(true); await 写能力开关("multi-contract", true);
    const p = await 结清齐的项目({ settleStatus: null, settleAmount: null, settleCurrency: null });
    for (const [a, c] of [[100000, "CNY"], [5000, "USD"]] as const) await prisma.entProjectContract.create({ data: { projectId: p.id, kind: "主合同", amount: a, currency: c, status: "生效", createdById: 管.id } });
    const hk = await 回款(p.id, 100000); await 以(财务, () => 确认回款(财务, hk, new Date(T0), "later"));
    await 汇率(true);
    for (const 开着 of [true, false]) {
      await 汇率(开着);
      const e = ((await 点结清(p.id)) as { error?: string }).error;
      expect(e).toContain("结算财务确认");
      expect(e).not.toContain("合同含多个币种");
      expect(e).not.toContain("打开「回款汇率」");
    }
  });
  it("纯规则：外币折算、缺汇率、外币分母", () => {
    const 合 = { 结算: { 状态: "已确认", 金额: 1000, 币种: "USD" }, 合同: { 数: 1000, 币: "USD" }, 汇率开着: true };
    expect(结清还差(数据({ 回款们: [{ amount: 1000, currency: "USD", confirmed: true }], ...合 }))).toEqual([]); // 同币种不要汇率
    expect(结清还差(数据({ 回款们: [{ amount: 7000, currency: "CNY", confirmed: true }], ...合, 分母率: 7 }))).toEqual([]);
    expect(结清还差(数据({ 回款们: [{ amount: 6000, currency: "CNY", confirmed: true }], ...合, 分母率: 7 }))).toEqual(["回款收齐"]);
    expect(结清还差(数据({ 回款们: [{ amount: 7000, currency: "CNY", confirmed: true }], ...合 }))).toEqual(["合同 / 结算金额的汇率没录，财务补汇率后可推"]);
    // 汇率关着：旧率、分母率一律忽略，话是打开回款汇率
    expect(结清还差(数据({ 回款们: [{ amount: 7000, currency: "CNY", confirmed: true }], ...合, 分母率: 7, 汇率开着: false }))).toEqual(["回款与结算币种不同，需系统管理员打开「回款汇率」、财务录汇率后可推"]);
    expect(结清还差(数据({ 回款们: [{ amount: 1000, currency: "USD", confirmed: true, fxRate: 7 }], 结算: { 状态: "已确认", 金额: 5000, 币种: "CNY" }, 合同: { 数: 5000, 币: "CNY" }, 汇率开着: false }))).toEqual(["回款与结算币种不同，需系统管理员打开「回款汇率」、财务录汇率后可推"]);
  });
});

describe("五、已过节点不回拦", () => {
  it("已经在生产备货的项目（首款没确认）照常往后走；已有结局的不再拦", async () => {
    await 开(true);
    const p = await 建项目({ phase: "订单", node: "生产备货" }); await 回款(p.id);
    // 生产备货自己配了备货状态必填会拦；这里只验证拦的话里没有财务项
    const r = (await 以(销售, () => 改节点(销售, p.id, { phase: "订单", node: "物流运输", result: null }))) as { error?: string };
    expect(r.error ?? "").not.toContain("财务");
  });
});
