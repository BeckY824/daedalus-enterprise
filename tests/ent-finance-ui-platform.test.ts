/**
 * T-1056 项目页平台单卡（界面-06）：逐角色读出的标志；负责人读不到到账；看到的数和币种不符被拒；主管替下属被拒；总开关关着照旧。
 * 测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
const 闸 = vi.hoisted(() => ({ 前: null as null | (() => Promise<void>) }));
// 只拦下一次开写事务（一次性），用来定两笔的先后
vi.mock("@/lib/check-then-write", async (原) => {
  const m = await 原<typeof import("@/lib/check-then-write")>();
  return { ...m, 查完再写: async (...a: Parameters<typeof m.查完再写>) => { const 停 = 闸.前; 闸.前 = null; if (停) await 停(); return m.查完再写(...a); } };
});
vi.mock("next/navigation", async (原) => ({ ...(await 原<object>()), useRouter: () => ({ refresh: () => {} }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import PlatformCard from "@/packs/finance/ui/projects/id/finance/PlatformCard";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 读平台单卡 } from "@/packs/finance/lib/board/platform-card";
import * as 动 from "@/packs/finance/ui/projects/id/finance/platform-actions";
import type { SessionUser } from "@/lib/auth";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 别人: 人, 主管: 人, 只读: 人, 财务: 人, 管: 人, 生产: 人, 发运: 人, 客户id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
const 今 = 北京日(new Date(T0));
const 造人 = async (key: string, role: string, bizRole: string, 补: Record<string, unknown> = {}): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...补 } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director");
  主管 = await 造人("up", "MANAGER", "sales_mgr");
  销售 = await 造人("s1", "SALES", "sales", { managerId: 主管.id });
  别人 = await 造人("s2", "SALES", "sales");
  只读 = await 造人("ro", "SALES", "admin");
  财务 = await 造人("fin", "SALES", "admin");
  生产 = await 造人("pd", "SALES", "sales"); 发运 = await 造人("sh", "SALES", "sales");
  mocks.user = { ...管 };
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  await prisma.projectExceptionCategory.createMany({ data: [{ id: "dispute-cancel", name: "纠纷取消" }, { id: "void", name: "作废" }] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 项目 = async (名 = "编造订单", 补: Record<string, unknown> = {}) => {
  const p = await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", ...补 } });
  忘掉企业版范围();
  return p.id;
};
const 成 = async <T extends { ok: boolean; error?: string }>(r: Promise<T>): Promise<T> => { const x = await r; expect(x.error).toBeUndefined(); return x; };
/** 单位万：订单金额按「万」原样当元存，算法不看单位 */
const 平台单 = async (额: number, 币 = "CNY", 名?: string, 补: Record<string, unknown> = {}) => {
  const id = await 项目(名 ?? `编造订单${额}`, 补);
  await 成(以(销售, () => 动.标平台单Action(id, true)));
  await 成(以(销售, () => 动.填订单金额Action(id, { amount: 额, currency: 币 })));
  return id;
};
const 建批 = async (ids: string[], 补: Record<string, unknown> = {}) => (await 成(以(财务, () => 动.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: ids, ...补 })))) as { ok: true; id: string };
const 笔数 = (批: string) => prisma.entPlatformReceipt.count({ where: { settleId: 批 } });
const 到账 = async (批: string, 额: number, 流水?: string) => {
  const 看到笔数 = await 笔数(批);
  const r = (await 成(以(财务, () => 动.登记到账Action(批, { amount: 额, currency: "CNY", paidAt: 今, receiptNo: 流水, 看到笔数 })))) as { ok: true; id: string };
  await 成(以(财务, () => 动.确认到账Action(r.id)));
  return r.id;
};
const 读 = (u: 人, id: string) => 以(u, () => 读平台单卡(u as unknown as SessionUser, id));
const 能的 = async (u: 人, id: string) => Object.entries((await 读(u, id)) ?? {}).filter(([k, v]) => k.startsWith("能") && v === true).map(([k]) => k).sort();
const 库里 = (id: string) => prisma.entProjectFinance.findUnique({ where: { projectId: id }, select: { orderAmount: true, orderCurrency: true, cancelStatus: true, cancelKeepAmount: true, cancelKeepCurrency: true } });
const 取消状态 = async (id: string) => { await prisma.project.update({ where: { id }, data: { result: "异常状态", exceptionCategoryId: "dispute-cancel" } }); 忘掉企业版范围(); };

describe("平台单卡：逐角色标志", () => {
  it("没标：只有负责人、系统管理员有「标」；别人不下发", async () => {
    const id = await 项目();
    for (const u of [销售, 管]) expect(await 能的(u, id), u.name).toEqual(["能标"]);
    for (const u of [别人, 主管, 财务, 只读, 生产, 发运]) expect(await 读(u, id), u.name).toBeNull();
    for (const u of [主管, 别人, 财务]) expect(await 以(u, () => 动.标平台单Action(id, true)), u.name).toMatchObject({ ok: false });
  });
  it("标了没进批：负责人能填金额，财务能取消标记，主管只看、替下属动被拒", async () => {
    const id = await 项目();
    await 成(以(销售, () => 动.标平台单Action(id, true)));
    expect(await 读(销售, id)).toMatchObject({ 平台单: true, 金额: null, 默认币: "CNY", 本人: true, 批: null });
    expect(await 能的(销售, id)).toEqual(["能填"]);
    expect(await 能的(财务, id)).toEqual(["能取消"]);
    expect(await 能的(主管, id)).toEqual([]);
    expect(await 能的(管, id)).toEqual(["能取消", "能填"]);
    expect(await 以(主管, () => 动.填订单金额Action(id, { amount: 9, currency: "CNY" }))).toMatchObject({ ok: false });
    expect(await 以(主管, () => 动.标平台单Action(id, false))).toMatchObject({ ok: false });
  });
  it("进了批次：负责人能填退货、拿得到批次编号但读不到到账；财务确认退货按看到的数", async () => {
    const id = await 平台单(20), b = await 建批([id]);
    await 到账(b.id, 7);
    const 卡 = (await 读(销售, id))!;
    expect(卡).toEqual({
      平台单: true, 本人: true, 金额: { amount: 20, currency: "CNY" }, 默认币: "CNY", 批: { 结清: false, 批次id: b.id }, 退货: null, 取消: null,
      能标: false, 能填: false, 能取消: false, 能填退货: true, 能确认退货: false, 能确认取消: false, 能改留下: false,
    });
    expect(JSON.stringify(卡)).not.toContain("到账");
    expect(await 以(主管, () => 动.填退货Action(b.id, id, 5))).toMatchObject({ ok: false });
    expect((await 读(主管, id))!.批).toEqual({ 结清: false });
    await 成(以(销售, () => 动.填退货Action(b.id, id, 5)));
    expect((await 读(财务, id))!.退货).toEqual({ amount: 5, 已确认: false });
    expect(await 能的(财务, id)).toEqual(["能确认退货"]);
    expect(await 以(财务, () => 动.确认退货Action(b.id, id, 4))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 动.确认退货Action(b.id, id, 5))).toMatchObject({ ok: false });
    await 成(以(财务, () => 动.确认退货Action(b.id, id, 5)));
    expect((await 读(销售, id))!.退货).toEqual({ amount: 5, 已确认: true });
    expect(await 能的(销售, id)).toEqual([]);
    expect(await 能的(财务, id)).toEqual(["能填退货"]);
  });
  it("整单取消：财务确认、能改；进了有确认到账的批次不能改", async () => {
    const id = await 平台单(20);
    expect(await 能的(财务, id)).toEqual(["能取消"]);
    await 取消状态(id);
    expect(await 能的(财务, id)).toEqual(["能取消", "能确认取消"]);
    await 成(以(财务, () => 动.确认平台单取消Action(id, { keep: 3, currency: "CNY" })));
    expect((await 读(财务, id))!.取消).toEqual({ 留下: 3 });
    expect(await 能的(财务, id)).toEqual(["能取消", "能改留下"]);
    expect(await 能的(销售, id)).toEqual([]);
    const b = await 建批([id]);
    await 到账(b.id, 3);
    expect(await 能的(财务, id)).toEqual([]);
  });
  it("看不了金额的人不下发；总开关关着照旧什么都不下发", async () => {
    const id = await 平台单(20);
    for (const u of [别人, 生产, 发运]) expect(await 读(u, id), u.name).toBeNull();
    await 开(false);
    for (const u of [销售, 财务, 管]) expect(await 读(u, id), u.name).toBeNull();
    expect(await 读(销售, await 项目("编造普通单"))).toBeNull();
  });
});

describe("返修：没填订单金额的平台单、改确认过的退货", () => {
  it("没填订单金额又填了留下金额：先回请填订单金额，不说币种变了", async () => {
    const id = await 项目();
    await 成(以(销售, () => 动.标平台单Action(id, true)));
    await 取消状态(id);
    const 话 = { ok: false, error: "平台单请先填平台订单金额" };
    expect(await 以(财务, () => 动.确认平台单取消Action(id, { keep: 3, currency: "CNY" }))).toEqual(话);
    await 成(以(财务, () => 动.确认平台单取消Action(id, { keep: null })));
    expect(await 以(财务, () => 动.改平台单留下金额Action(id, { keep: 3, currency: "CNY" }))).toEqual({ ok: false, error: "这单取消时没填平台订单金额：先改回进行中，由负责人填上订单金额，再取消" });
  });
  it("财务、系统管理员能改确认过的退货：数对不上或没带数拒，改完回到没确认；负责人仍不能", async () => {
    const id = await 平台单(20), b = await 建批([id]);
    await 成(以(销售, () => 动.填退货Action(b.id, id, 5)));
    await 成(以(财务, () => 动.确认退货Action(b.id, id, 5)));
    for (const u of [财务, 管]) {
      expect(await 能的(u, id), u.name).toContain("能填退货");
      expect((await 读(u, id))!.批!.批次id).toBe(b.id);
      expect(await 以(u, () => 读平台单卡(u as unknown as SessionUser, id).then((d) => renderToStaticMarkup(createElement(PlatformCard, { projectId: id, 数据: d! }))))).toContain("改退货");
    }
    expect(await 能的(销售, id)).toEqual([]);
    expect(await 以(销售, () => 动.填退货Action(b.id, id, 4, 5))).toMatchObject({ ok: false });
    for (const 看到的 of [4, undefined]) expect(await 以(财务, () => 动.填退货Action(b.id, id, 4, 看到的))).toEqual({ ok: false, error: "内容刚改过，刷新再看" });
    await 成(以(财务, () => 动.填退货Action(b.id, id, 4, 5)));
    expect((await 读(财务, id))!.退货).toEqual({ amount: 4, 已确认: false });
    await 成(以(财务, () => 动.确认退货Action(b.id, id, 4)));
    await 成(以(管, () => 动.填退货Action(b.id, id, null, 4)));
    expect((await 读(财务, id))!.退货).toBeNull();
  });
  it("页面停在旧退货数（库里已被改、回到没确认）：撤掉、改数、填都拒，库里那笔还在", async () => {
    const id = await 平台单(20), b = await 建批([id]);
    const 拒 = { ok: false, error: "内容刚改过，刷新再看" };
    await 成(以(销售, () => 动.填退货Action(b.id, id, 5, null)));
    await 成(以(财务, () => 动.确认退货Action(b.id, id, 5)));
    await 成(以(管, () => 动.填退货Action(b.id, id, 8, 5)));
    for (const [数, 看到的] of [[null, 5], [3, 5], [3, null]] as const) {
      expect(await 以(财务, () => 动.填退货Action(b.id, id, 数, 看到的))).toEqual(拒);
      expect((await 读(财务, id))!.退货).toEqual({ amount: 8, 已确认: false });
    }
  });
  it("批次作废后照旧改不了", async () => {
    const id = await 平台单(20), b = await 建批([id]);
    await 成(以(销售, () => 动.填退货Action(b.id, id, 5)));
    await 成(以(财务, () => 动.确认退货Action(b.id, id, 5)));
    await 成(以(财务, () => 动.作废批次Action(b.id, "编造原因")));
    expect(await 能的(财务, id)).not.toContain("能填退货");
    expect(await 以(财务, () => 动.填退货Action(b.id, id, 4, 5))).toMatchObject({ ok: false });
  });
});

describe("钱和币种", () => {
  it("先填数后换币种：按提交那一下页面上的币种记", async () => {
    const id = await 平台单(9);
    await 成(以(销售, () => 动.填订单金额Action(id, { amount: 9, currency: "USD", 看到金额: 9, 看到币种: "CNY" })));
    expect(await 库里(id)).toMatchObject({ orderAmount: 9, orderCurrency: "USD" });
  });
  it("同一框里有一格不对：两格都不改", async () => {
    const id = await 平台单(9);
    expect(await 以(销售, () => 动.填订单金额Action(id, { amount: 8, currency: "XX" }))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 动.填订单金额Action(id, { amount: 0, currency: "USD" }))).toMatchObject({ ok: false });
    expect(await 库里(id)).toMatchObject({ orderAmount: 9, orderCurrency: "CNY" });
  });
  it("不带币种、页面币种过期：拒，一行不写", async () => {
    const id = await 平台单(20);
    expect(await 以(销售, () => 动.填订单金额Action(id, { amount: 8 } as never))).toMatchObject({ ok: false });
    await 取消状态(id);
    expect(await 以(财务, () => 动.确认平台单取消Action(id, { keep: 3 }))).toMatchObject({ ok: false });
    // 财务页面停在人民币，负责人这中间改成了美元
    await 成(以(销售, () => 动.填订单金额Action(id, { amount: 20, currency: "USD", 看到金额: 20, 看到币种: "CNY" })));
    expect(await 以(财务, () => 动.确认平台单取消Action(id, { keep: 3, currency: "CNY" }))).toMatchObject({ ok: false });
    expect(await 库里(id)).toMatchObject({ orderAmount: 20, orderCurrency: "USD", cancelStatus: null, cancelKeepAmount: null });
    await 成(以(财务, () => 动.确认平台单取消Action(id, { keep: 3, currency: "USD" })));
    expect(await 以(财务, () => 动.改平台单留下金额Action(id, { keep: 4, currency: "CNY" }))).toMatchObject({ ok: false });
    expect(await 库里(id)).toMatchObject({ cancelKeepAmount: 3, cancelKeepCurrency: "USD" });
  });
  it("退货只认批次编号：批次作废重建后，旧页面填不进去", async () => {
    const id = await 平台单(20), 旧 = await 建批([id]);
    await 成(以(财务, () => 动.作废批次Action(旧.id, "编造原因")));
    await 成(以(销售, () => 动.填订单金额Action(id, { amount: 20, currency: "USD", 看到金额: 20, 看到币种: "CNY" })));
    await 建批([id], { currency: "USD" });
    expect(await 以(销售, () => 动.填退货Action(旧.id, id, 5))).toMatchObject({ ok: false });
  });
  it("开着读一次的耗时", async () => {
    const id = await 平台单(20);
    await 建批([id]);
    const 起 = performance.now();
    for (let i = 0; i < 20; i++) await 读(销售, id);
    console.log(`读平台单卡 平均 ${((performance.now() - 起) / 20).toFixed(1)}ms`);
  });
});

describe("平台单卡：画出来的按钮跟着标志走", () => {
  const 画 = async (u: 人, id: string) => renderToStaticMarkup(createElement(PlatformCard, { projectId: id, 数据: (await 读(u, id))! }));
  it("没标只有「标为平台单」；标了没填额有提示和附件那一行；财务只有取消标记", async () => {
    const id = await 项目();
    expect(await 画(销售, id)).toContain("标为平台单");
    await 成(以(销售, () => 动.标平台单Action(id, true)));
    const 本人 = await 画(销售, id), 财 = await 画(财务, id);
    for (const 话 of ["平台单请先填平台订单金额", "平台订单记录请传到项目附件", "填订单金额", "还没进批次"]) expect(本人, 话).toContain(话);
    expect(本人).not.toContain("取消平台标记");
    expect(财).toContain("取消平台标记");
    expect(财).not.toContain("填订单金额</");
  });
});
