/**
 * T-1611：财务总览里要点收齐的单（别的币种顶过），单上余额折人民币。造数照 ent-finance-ui-overview.test.ts；数据编造，时间固定注入。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Overview from "@/packs/finance/ui/invoicing/board/Overview";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {}, push: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京时刻 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 读财务总览, type 额 } from "@/packs/finance/lib/board/board-sum";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 别人: 人, 财务: 人, 管: 人, 客户id = "";
const T0 = 北京时刻("2001-02-03 10:00").getTime(), 天 = 86_400_000;
const 前 = new Date(T0 - 10 * 天), 今 = new Date(T0);
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("multi-contract", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director");
  销售 = await 造人("s1", "SALES", "sales");
  别人 = await 造人("s2", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin");
  mocks.user = { ...管 };
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造公司", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

/** 和产品里建出来的单一样：有建立时刻、有进订单那一下的节点记录（时刻跟签约日期走：打开前的 = 老单，打开后的 = 启用后） */
const 单 = async (补: Record<string, unknown> = {}) => {
  const 时 = (补.signDate as Date | undefined) ?? 今;
  const { id } = await prisma.project.create({ data: { name: "编造订单", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", signDate: 今, createdAt: 时, ...补 } });
  await prisma.projectNodeLog.create({ data: { projectId: id, userId: 销售.id, at: 时, fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货" } });
  return id;
};
const 合同 = (projectId: string, amount: number, currency = "CNY", 时 = 今, kind = "主合同") => prisma.entProjectContract.create({ data: { projectId, amount, currency, kind, createdAt: 时 } });
const 到账 = (projectId: string, amount: number, 补: Record<string, unknown> = {}) => prisma.entProjectPayment.create({ data: { projectId, amount, currency: "CNY", paidAt: 今, confirmedAt: 今, ...补 } });
const 汇率 = (projectId: string, rate: number) => prisma.entProjectFx.create({ data: { projectId, currency: "USD", rate, day: "d" } });
const 读 = async () => { 忘掉企业版范围(); const d = await 以(财务, () => 读财务总览(mocks.user as never)); expect(d).not.toBeNull(); return d!; };
const 行 = async (id: string) => (await 读()).客户.flatMap((c) => c.单).find((x) => x.id === id)!;

describe("T-1611 要点收齐的单余额折人民币", () => {
  it("只有一种币：余额照旧，没有余额折人民币", async () => {
    const p = await 单(); await 合同(p, 100); await 到账(p, 30);
    const x = await 行(p);
    expect(x.余额).toEqual([{ 币种: "CNY", 金额: 70 }]);
    expect(x.余额折人民币).toBeUndefined();
  });
  it("美元合同、到账美元加人民币、都有汇率：余额折人民币，等于客户行那单的余额", async () => {
    const p = await 单({ currency: "USD" }); await 合同(p, 100, "USD"); await 汇率(p, 7);
    await 到账(p, 30, { currency: "USD", fxRate: 7 }); await 到账(p, 140);
    const d = await 读();
    const x = d.客户[0].单[0];
    expect(x.余额折人民币).toBe(true);
    expect(x.余额).toEqual([{ 币种: "CNY", 金额: 350 }]);
    expect(d.客户[0].余额).toBe(350);
    expect(d.原币).toEqual([expect.objectContaining({ 币种: "USD", 跨币: true })]);
  });
  it("同上但缺汇率：余额空，缺汇率有 USD", async () => {
    const p = await 单({ currency: "USD" }); await 合同(p, 100, "USD");
    await 到账(p, 30, { currency: "USD", fxRate: 7 }); await 到账(p, 140);
    const x = await 行(p);
    expect(x.余额).toEqual([]);
    expect(x.余额折人民币).toBeUndefined();
    expect(x.缺汇率).toContain("USD");
  });
  it("老单两份只有一份跨币：两份人民币加起来", async () => {
    // 合同全是人民币，新加的那份收了美元（启用后跨币），历史未核那份没有到账
    const p = await 单({ signDate: 前 }); await 合同(p, 100, "CNY", 前); await 合同(p, 200, "CNY", 今, "补充协议");
    await prisma.entContractChange.create({ data: { projectId: p, status: "已生效", kind: "补充协议", oldAmount: null, newAmount: 200, newCurrency: "CNY", reason: "编造原因", byUserId: 销售.id } as never });
    await 到账(p, 10, { part: "新加的", currency: "USD", fxRate: 7 });
    const x = await 行(p);
    expect(x.余额折人民币).toBe(true);
    expect(x.余额).toEqual([{ 币种: "CNY", 金额: 230 }]);
  });
  it("老单人民币合同加美元补充协议、新加的那份收了人民币：那笔钱要从余额里扣掉", async () => {
    const p = await 单({ signDate: 前 }); await 合同(p, 100, "CNY", 前); await 合同(p, 20, "USD", 今, "补充协议"); await 汇率(p, 7);
    await prisma.entContractChange.create({ data: { projectId: p, status: "已生效", kind: "补充协议", oldAmount: null, newAmount: 20, newCurrency: "USD", reason: "编造原因", byUserId: 销售.id } as never });
    await 到账(p, 70, { part: "新加的" });
    const d = await 读(), x = d.客户[0].单[0];
    expect(x.余额).toEqual([{ 币种: "CNY", 金额: 170 }]);
    expect(d.客户[0].余额).toBe(170);
  });
  /** 只取单子行那一块：页头和客户行也有「余额」字样 */
  const 单行字 = async () => renderToStaticMarkup(createElement(Overview, { 数据: await 读() })).replaceAll("<!-- -->", "").split('class="fo-deals"')[1];
  it("老单历史合同额没填、启用后跨币：项目行不出现余额", async () => {
    const p = await 单({ signDate: 前 }); await 合同(p, 1000, "USD", 今, "补充协议"); await 汇率(p, 7);
    await prisma.entContractChange.create({ data: { projectId: p, status: "已生效", kind: "补充协议", oldAmount: null, newAmount: 1000, newCurrency: "USD", reason: "编造原因", byUserId: 销售.id } as never });
    await 到账(p, 3000, { part: "新加的" });
    const x = await 行(p);
    expect(x.应收).not.toBeNull();
    expect(x.余额算不出).toBe(true);
    const 字 = await 单行字();
    expect(字).toContain("已收");
    expect(字).not.toContain("余额");
  });
  it("只有美元、没录汇率：照旧写余额 ¥ 0", async () => {
    const p = await 单({ currency: "USD" }); await 合同(p, 10000, "USD");
    await 到账(p, 10000, { currency: "USD" });
    const x = await 行(p);
    expect(x.缺汇率).toContain("USD");
    expect(x.余额算不出).toBeUndefined();
    expect(await 单行字()).toMatch(/<span>余额 ¥\s?0<\/span>/);
  });
  it("平台单（没进批次）：不动", async () => {
    const p = await 单({ currency: "USD" });
    await prisma.entProjectFinance.create({ data: { projectId: p, platformOrder: true, orderAmount: 10, orderCurrency: "USD" } });
    await 到账(p, 20);
    const x = await 行(p);
    expect(x.平台).not.toBeNull();
    expect(x.余额折人民币).toBeUndefined();
    expect(x.余额).toEqual([]);
  });
});
