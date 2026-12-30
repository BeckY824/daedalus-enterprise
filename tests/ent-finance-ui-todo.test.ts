/**
 * T-1056 财务页「待办」：各类各造一条都列出、不看项目阶段；打开前就结清的不列、打开后点结清的不分新老都列；销售读到 null；批量放行逐单回。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
const 记 = vi.hoisted(() => ({ 开: false, 句: [] as string[], 们: new Set<unknown>() }));
vi.mock("@/generated/prisma", async (原) => {
  const m = await 原<typeof import("@/generated/prisma")>();
  class 记数Client extends m.PrismaClient {
    constructor(o: ConstructorParameters<typeof m.PrismaClient>[0] = {}) {
      super({ ...o, log: [{ emit: "event", level: "query" }, ...((o?.log as never[]) ?? [])] } as never);
      (this as unknown as { $on: (e: string, f: (x: { query: string }) => void) => void }).$on("query", (e) => { if (记.开 && !是连接探测(e.query)) 记.句.push(e.query); });
      记.们.add(this);
    }
  }
  return { ...m, PrismaClient: 记数Client };
});
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { 是连接探测, 都等齐 } from "./query-log";
import Todo, { 放行清单 } from "@/packs/finance/ui/invoicing/board/Todo";
import { 放行摆数, 放行摆数们 } from "@/packs/finance/lib/board/shipment-db";
import { 发货话 } from "@/packs/finance/lib/board/shipment-write";
import { 审变更 } from "@/packs/finance/lib/board/contract-change-db";
import { 看全部 } from "@/lib/team-scope";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 读财务待办 } from "@/packs/finance/lib/board/board-todo";
import * as 动 from "@/packs/finance/ui/projects/id/finance/shipment-actions";
import type { SessionUser } from "@/lib/auth";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 客户id: string;
const T0 = new Date(1_900_000_000_000);
const 天 = 86_400_000;
const 打开时 = new Date(T0.getTime() - 10 * 天);
const 现在 = new Date(T0.getTime() + 3 * 天);

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = null; } };
const 开 = async (板块: boolean) => {
  for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true);
  await 写能力开关("finance-board", 板块); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
};
const 读 = (u: 人) => 以(u, () => 读财务待办(u as unknown as SessionUser, 现在));

const 项目 = async (名: string, 补: Record<string, unknown> = {}) => (await prisma.project.create({
  data: { name: 名, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY", ...补 } as never,
})).id;
const 发货单 = (projectId: string) => prisma.entShipment.create({
  data: { projectId, status: "待放行", requestedById: 销售.id, requestedAt: T0, readyAt: T0, expectedAt: new Date(T0.getTime() + 5 * 天), method: "叫车", address: "编造地址", receiverName: "收货甲", receiverPhone: "13800000009", content: "设备一套" },
});
const 款齐 = async (projectId: string) => {
  await prisma.entPaymentStage.create({ data: { projectId, sort: 1, name: "发货前款", amount: 3000, currency: "CNY", triggerEvent: "签约", beforeShip: true, source: "手填" } });
  // 付款阶段要盖住整单应收，少录了系统不自动判
  await prisma.entPaymentStage.create({ data: { projectId, sort: 2, name: "尾款", amount: 7000, currency: "CNY", triggerEvent: "验收", beforeShip: false, source: "手填" } });
  await prisma.entProjectPayment.create({ data: { projectId, amount: 3000, currency: "CNY", paidAt: T0, createdAt: T0, confirmedAt: T0, confirmedById: 财务.id, userId: 销售.id } });
};
const 结清 = (名: string, closedAt: Date, 补: Record<string, unknown> = {}) => 项目(名, { node: "交付结清", result: "交付结清", closedAt, createdAt: new Date(1000), ...补 });

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, {});
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
});

describe("财务待办", () => {
  it("每类各造一条都列出、不看项目阶段；打开后点结清的不分新老都列，打开前结清的和已确认的不列", async () => {
    await 开(true); await 记启用时间(打开时);
    // 阶段故意放在线索，有事照列
    const 甲 = await 项目("编造项目甲", { phase: "线索", node: "初步沟通" });
    await 发货单(await 项目("编造项目放行"));
    const 款 = await prisma.entProjectPayment.create({ data: { projectId: 甲, amount: 500, currency: "CNY", paidAt: T0, createdAt: T0, userId: 销售.id } });
    await prisma.entRefund.create({ data: { projectId: 甲, kind: "退多付", paymentId: 款.id, amount: 100, currency: "CNY", byUserId: 销售.id, createdAt: T0 } });
    await prisma.entContractChange.create({ data: { projectId: 甲, kind: "改金额", oldAmount: 10000, oldCurrency: "CNY", newAmount: 12000, newCurrency: "CNY", reason: "加配件", byUserId: 销售.id, createdAt: T0 } });
    await prisma.entContractChange.create({ data: { projectId: 甲, kind: "改金额", newAmount: 9000, newCurrency: "CNY", reason: "财务自己发的", byUserId: 财务.id, createdAt: new Date(T0.getTime() + 1000) } });
    await prisma.entInvoiceRequest.create({ data: { projectId: 甲, title: "编造抬头", invoiceKind: "普票", amount: 300, currency: "CNY", byUserId: 销售.id, createdAt: T0 } });
    // 普通单取消：按项目真的转了纠纷取消认；打开前就取消的不列
    await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, create: { id: "dispute-cancel", name: "纠纷取消" }, update: {} });
    await 项目("编造项目取消", { result: "异常状态", exceptionCategoryId: "dispute-cancel", closedAt: T0 });
    await 项目("编造项目打开前取消", { result: "异常状态", exceptionCategoryId: "dispute-cancel", closedAt: new Date(打开时.getTime() - 天) });
    const 老单 = await 结清("编造项目老单", T0);
    await 结清("编造项目打开前结清", new Date(打开时.getTime() - 天));
    await 结清("编造项目已确认", T0, { settleStatus: "已确认", settleAmount: 1 });

    const d = (await 读(财务))!;
    expect([d.放行.length, d.到账.length, d.退款.length, d.合同.length, d.开票.length, d.取消.length, d.结算.length]).toEqual([1, 1, 1, 2, 1, 1, 1]);
    expect(d.结算[0]).toMatchObject({ id: 老单, 提人: "测试销售甲", 天: 3, 金额: 10000 });
    expect(d.到账[0]).toMatchObject({ 金额: 500, 提人: "测试销售甲", 天: 3, 能办: true, 凭证: [], 项目: "编造项目甲", 客户: "编造客户一" });
    expect(d.放行[0]).toMatchObject({ 能办: true, 默认追款人: 销售.id });
    expect(d.放行[0].期望日).toBeTruthy();
    // 自己发起的变更不给审按钮
    expect(d.合同.map((x) => x.能办)).toEqual([true, false]);
    // 「打开」直接落到要办的那张卡，不停在项目页顶上
    for (const [们, 落] of [[d.放行, "project-shipment"], [d.到账, "project-pay-wait"], [d.合同, "contract-change-card"], [d.退款, "project-refund"]] as const)
      expect(们.length && 们.every((x) => x.链.endsWith(`?card=${落}#${落}`)), 落).toBe(true);
    expect(renderToStaticMarkup(createElement(Todo, { 数据: { ...d, 开票: [] } })).split("您发起的，要另一位审")).toHaveLength(2);
    expect(await 读(管)).not.toBeNull();
  });

  it("打开前登记的回款不进待办，打开后登记的进，条数和列表一致；没记打开时刻不列", async () => {
    await 开(true);
    const 甲 = await 项目("编造项目甲");
    const 款 = (createdAt: Date) => prisma.entProjectPayment.create({ data: { projectId: 甲, amount: 500, currency: "CNY", paidAt: createdAt, createdAt, userId: 销售.id } });
    const 旧 = await 款(new Date(打开时.getTime() - 天));
    expect((await 读(财务))!.到账).toEqual([]);
    await 记启用时间(打开时); invalidateSettingsCache();
    expect((await 读(财务))!.到账).toEqual([]);
    const 新 = await 款(T0);
    const d = (await 读(财务))!;
    expect([d.到账.length, d.到账.map((x) => x.id)]).toEqual([1, [新.id]]);
    // 旧的那笔还在、没被改成已确认，项目页仍能点
    expect(await prisma.entProjectPayment.findUnique({ where: { id: 旧.id }, select: { confirmedAt: true } })).toEqual({ confirmedAt: null });
  });

  it("销售读到 null；总开关关着财务也读到 null", async () => {
    await 开(true);
    expect(await 读(销售)).toBeNull();
    await 开(false);
    expect(await 读(财务)).toBeNull();
  });

  it("批量放行里混一张旧版本：逐单回；销售直接调动作被拦", async () => {
    await 开(true); await 记启用时间(打开时);
    const [a, b] = [await 项目("编造项目一"), await 项目("编造项目二")];
    await 款齐(a); await 款齐(b); await 发货单(a); await 发货单(b);
    const d = (await 读(财务))!;
    expect(d.放行.map((x) => x.数?.款齐)).toEqual([true, true]);
    const 单们 = d.放行.map((x, i) => ({ id: x.id, version: i ? "旧的" : x.版本 }));
    const 拒 = await 以(销售, () => 动.批量放行动作(单们));
    expect((拒 as unknown as { ok: boolean }[]).some((x) => x.ok)).toBe(false);
    const 回 = await 以(财务, () => 动.批量放行动作(单们));
    expect(回).toMatchObject([{ id: 单们[0].id, ok: true }, { id: 单们[1].id, ok: false, error: "内容刚改过，刷新再看" }]);
    expect((await 读(财务))!.放行.map((x) => x.id)).toEqual([单们[1].id]);
  });

  const 画 = (d: Awaited<ReturnType<typeof 读>>) => renderToStaticMarkup(createElement(Todo, { 数据: d }));
  const 放行两单 = async () => {
    await 开(true); await 记启用时间(打开时);
    for (const 名 of ["编造项目一", "编造项目二"]) { const id = await 项目(名); await 款齐(id); await 发货单(id); }
    return (await 读(财务))!;
  };

  it("一张没勾：放行按钮点不了、写明先勾，另给勾全部款齐的；清单逐单列客户和项目", async () => {
    const d = await 放行两单();
    const html = 画(d);
    expect(html).toMatch(/<button[^>]*disabled[^>]*>(?:(?!<\/button>).)*先勾要放行的单/);
    expect(html).toContain("勾上全部款齐的（2 单）");
    expect(html).not.toContain("放行款齐的 2 单");
    const 单 = renderToStaticMarkup(createElement(放行清单, { 单们: d.放行 }));
    for (const x of ["共 2 单", "编造客户一", "编造项目一", "编造项目二"]) expect(单).toContain(x);
  });

  it("平台单收齐了也人工看：不算款齐、不能勾，批量放行和直接同意服务端都拒；看过确认才放", async () => {
    const d0 = await 放行两单();
    const 平 = d0.放行[0];
    await prisma.entProjectFinance.create({ data: { projectId: 平.projectId, platformOrder: true } });
    const d = (await 读(财务))!;
    const 行 = d.放行.find((x) => x.id === 平.id)!;
    expect(行.数).toMatchObject({ 平台单: true, 款齐: null, 不自动判: expect.stringContaining("平台单") });
    expect(await 以(财务, () => 放行摆数(财务 as never, 平.projectId))).toEqual(行.数);
    expect(画(d)).toContain("勾上全部款齐的（1 单）");
    expect(await 以(财务, () => 动.批量放行动作([{ id: 平.id, version: 行.版本 }]))).toMatchObject([{ id: 平.id, ok: false }]);
    const 同意 = (confirmUnjudged?: boolean) => 以(财务, () => 动.放行发货动作(平.projectId, 平.id, { verdict: "同意", version: 行.版本, confirmUnjudged }));
    expect(await 同意()).toEqual({ ok: false, error: expect.stringContaining("平台单") });
    expect((await prisma.entShipment.findUnique({ where: { id: 平.id } }))!.verdict).toBeNull();
    expect(await 同意(true)).toMatchObject({ ok: true });
  });

  it("平台单有付款阶段没收齐：照原来直接拒，财务确认也不放", async () => {
    const d0 = await 放行两单();
    const 平 = d0.放行[0];
    await prisma.entProjectFinance.create({ data: { projectId: 平.projectId, platformOrder: true } });
    await prisma.entProjectPayment.updateMany({ where: { projectId: 平.projectId }, data: { amount: 1000 } });
    const d = (await 读(财务))!;
    const 行 = d.放行.find((x) => x.id === 平.id)!;
    expect(行.数).toMatchObject({ 平台单: true, 款齐: false, 不自动判: null });
    expect(画(d)).toContain("款没齐");
    expect(画(d)).toContain("勾上全部款齐的（1 单）");
    expect(await 以(财务, () => 动.批量放行动作([{ id: 平.id, version: 行.版本 }]))).toMatchObject([{ id: 平.id, ok: false }]);
    expect(await 以(财务, () => 动.放行发货动作(平.projectId, 平.id, { verdict: "同意", version: 行.版本, confirmUnjudged: true }))).toEqual({ ok: false, error: 发货话.款没到 });
    expect((await prisma.entShipment.findUnique({ where: { id: 平.id } }))!.verdict).toBeNull();
  });

  it("服务端没带单子编号就拒", async () => {
    await 开(true);
    for (const 参 of [[], [{ version: "x" }], [{ id: "", version: "x" }], undefined]) {
      const 回 = await 以(财务, () => 动.批量放行动作(参 as never));
      expect(回).toEqual([{ id: "", ok: false, error: "先勾要放行的单" }]);
    }
  });

  it("样式：待办整列不被里面的表撑宽", () => {
    expect(readFileSync("src/packs/finance/ui/invoicing/board/todo.css", "utf8")).toMatch(/\.ftd \{[^}]*grid-template-columns: minmax\(0, 1fr\)/);
  });

  it("版本是摘要：收货人、电话、地址原文不出现；改了内容版本就变", async () => {
    const d = await 放行两单();
    for (const x of d.放行) expect(x.版本).toMatch(/^[0-9a-f]{64}$/);
    await prisma.entShipment.update({ where: { id: d.放行[0].id }, data: { receiverPhone: "13800000008" } });
    expect((await 读(财务))!.放行.find((x) => x.id === d.放行[0].id)!.版本).not.toBe(d.放行[0].版本);
    expect(await 以(财务, () => 动.批量放行动作([{ id: d.放行[0].id, version: d.放行[0].版本 }]))).toMatchObject([{ ok: false, error: "内容刚改过，刷新再看" }]);
  });

  it("到账行摆出付款方、到账日、凭证链接", async () => {
    await 开(true); await 记启用时间(打开时);
    const 甲 = await 项目("编造项目甲");
    const 款 = await prisma.entProjectPayment.create({ data: { projectId: 甲, amount: 500, currency: "CNY", paidAt: T0, createdAt: T0, userId: 销售.id, payerName: "编造付款公司" } });
    const 证 = await prisma.attachment.create({ data: { projectId: 甲, paymentId: 款.id, name: "编造回单.png", mime: "image/png", size: 1, sha256: "x", userId: 销售.id } as never });
    const d = (await 读(财务))!;
    expect(d.到账[0]).toMatchObject({ 付款方: "编造付款公司", 到账日: 北京日(new Date(T0)) });
    const html = 画(d);
    for (const x of ["付款方 编造付款公司", `到账 ${北京日(new Date(T0))}`, `href="/api/attachments/${证.id}"`, "编造回单.png"]) expect(html).toContain(x);
  });

  it("待重审同意要带看到的金额和币种，对不上就拒", async () => {
    await 开(true);
    const 甲 = await 项目("编造项目甲");
    const c = await prisma.entContractChange.create({ data: { projectId: 甲, kind: "改金额", status: "待重审", oldAmount: 10000, oldCurrency: "CNY", newAmount: 13000, newCurrency: "CNY", signedAmount: 13000, signedCurrency: "CNY", reason: "加配件", byUserId: 销售.id, createdAt: T0 } });
    const 审 = (看到的钱?: { 金额: number; 币种: string }) => 以(财务, () => 审变更(财务 as never, c.id, { 同意: true, 看到的: "待重审", 看到的钱 }));
    for (const x of [undefined, { 金额: 12000, 币种: "CNY" }, { 金额: 13000, 币种: "USD" }]) expect(await 审(x)).toEqual({ ok: false, error: "金额刚改过，刷新再看" });
    expect(await 审({ 金额: 13000, 币种: "CNY" })).toMatchObject({ ok: true });
  });

  it("放行摆数批量读：查询条数不随行数涨，结果和逐单读一样", async () => {
    await 开(true); await 记启用时间(打开时);
    const ids: string[] = [];
    const 造 = async (名: string, 齐: boolean) => { const id = await 项目(名); if (齐) await 款齐(id); await 发货单(id); ids.push(id); };
    const 量 = async (fn: () => Promise<unknown>) => {
      记.开 = true; await 都等齐(记.们 as never, 记.句); 记.句 = [];
      try { await fn(); await 都等齐(记.们 as never, 记.句); return 记.句.length; } finally { 记.开 = false; }
    };
    await 造("编造项目一", true);
    const 一行 = await 量(() => 读(财务));
    for (let i = 0; i < 5; i++) await 造(`编造项目多${i}`, i % 2 === 0);
    await prisma.entProjectFinance.create({ data: { projectId: ids[1], platformOrder: true } });
    const 六行 = await 量(() => 读(财务));
    console.log(`探针|查询条数 1 行 ${一行} 6 行 ${六行}`); const 表 = 记.句.reduce<Record<string, number>>((m, q) => { const t = q.match(/FROM `main`\.`(\w+)`/)?.[1] ?? q.slice(0, 20); m[t] = (m[t] ?? 0) + 1; return m; }, {}); console.log(`探针|${JSON.stringify(表)}`);
    expect(六行).toBeLessThanOrEqual(一行);
    const [批, 逐] = await 以(财务, () => 看全部(async () => [await 放行摆数们(财务 as never, ids), await Promise.all(ids.map((id) => 放行摆数(财务 as never, id)))] as const));
    expect(ids.map((id) => 批.get(id))).toEqual(逐);
  });
});
