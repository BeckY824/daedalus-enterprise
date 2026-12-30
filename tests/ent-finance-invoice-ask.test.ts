/**
 * T-1056 开票状态和开票申请：负责人、财务能改「要票」；要票的由负责人提申请、撤回、再提；财务录发票对上申请、退回；
 * 发票作废后申请回到待开。总开关关着：一次不查不写。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {} }), usePathname: () => "/", useSearchParams: () => new URLSearchParams(), redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));

import { prisma } from "@/lib/prisma";
import { 北京日 } from "./helpers/beijing-date";
import { 种消息, 读了 } from "./helpers/notice-wiring";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 看全部 } from "@/lib/team-scope";
import { 建发票, 作废发票 } from "@/packs/finance/lib/proof-db";
import { 存开票意向, 提开票申请, 撤回开票申请, 退回开票申请, 读开票卡, 读待开申请们, 已有新申请话, 不要票了话, 只要票话, 已有在途话, 处理过话 } from "@/packs/finance/lib/board/invoice-ask-db";
import { 读财务挂载 } from "@/packs/finance/ui/projects/id/finance/load";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import InvoiceAskCard from "@/packs/finance/ui/projects/id/finance/InvoiceAskCard";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 财务: 人, 项目id: string, 客户id: string;
const T0 = new Date(1_900_000_000_000);

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };
const 表单 = (补: Record<string, unknown> = {}) => ({ title: "编造抬头公司", taxNo: "91000000TEST", invoiceKind: "专票", taxRate: 13, amount: 5000, currency: "CNY", note: "编造备注", ...补 });
const 意向 = (v: string, u: 人 = 销售) => 以(u, () => 存开票意向(u, 项目id, v, T0));
const 提 = (补: Record<string, unknown> = {}, u: 人 = 销售) => 以(u, () => 提开票申请(u, 项目id, 表单(补), T0));
const 提好 = async (补: Record<string, unknown> = {}) => { const r = await 提(补); if (!r.ok) throw new Error(r.error); return r.id; };
const 录票 = (askId: string | undefined, no = "A0001", amount = 5000) => 以(财务, () => 建发票(财务, 项目id, { amount, currency: "CNY", invoiceDate: 北京日(T0), invoiceNo: no, askId }));
const 申请 = (id: string) => 看全部(() => prisma.entInvoiceRequest.findUnique({ where: { id } }));
const 通知 = (u: 人) => prisma.entNotice.findMany({ where: { userId: u.id }, orderBy: { createdAt: "asc" } });

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY" } })).id;
  刷(); 忘掉企业版范围(); mocks.user = { ...管 };
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.restoreAllMocks(); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("要票 / 不要票", () => {
  it("负责人、财务、系统管理员能改，留日志；别人直接调改不了", async () => {
    await 开(true);
    for (const [u, v] of [[销售, "要票"], [财务, "不要票"], [管, "还没定"]] as const) {
      expect(await 意向(v, u), u.name).toEqual({ ok: true });
      expect((await prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } }))!).toMatchObject({ invoiceWish: v, invoiceWishById: u.id, invoiceWishAt: T0 });
    }
    expect(await 意向("要票", 别的销售)).toMatchObject({ ok: false });
    expect(await 意向("随便")).toMatchObject({ ok: false });
    expect(await 看全部(() => prisma.auditLog.count({ where: { action: "invoice-wish" } }))).toBe(3);
  });
});

describe("开票申请", () => {
  it("要票的单由负责人提：记抬头和付款方、通知财务不带金额、同时只有一张在途、撤回后能再提", async () => {
    await 开(true);
    expect(await 提()).toEqual({ ok: false, error: 只要票话 });
    await 意向("要票");
    for (const u of [财务, 别的销售]) expect(await 提({}, u), u.name).toMatchObject({ ok: false });
    expect(await 提({ title: " " })).toMatchObject({ ok: false });
    expect(await 提({ taxNo: "" })).toMatchObject({ ok: false });
    expect(await 提({ amount: 0 })).toMatchObject({ ok: false });
    const 一 = await 提好({ payerName: "编造付款方" });
    expect(await 申请(一)).toMatchObject({ status: "待开", amount: 5000, taxRate: 13, byUserId: 销售.id });
    expect((await prisma.entCustomerBilling.findMany({ where: { customerId: 客户id }, orderBy: { kind: "asc" } })).map((x) => [x.kind, x.name])).toEqual([["付款方", "编造付款方"], ["抬头", "编造抬头公司"]]);
    const 信 = await 通知(财务);
    expect(信).toHaveLength(1);
    expect(信[0].title + 信[0].body).not.toMatch(/5000|5,000/);
    expect([信[0].link, 信[0].body]).toEqual([`/invoicing?tab=${encodeURIComponent("待办")}&todo=${encodeURIComponent(`开票:${一}`)}`, "请到财务页开票。"]);
    expect(await 提()).toEqual({ ok: false, error: 已有在途话 });
    expect(await 意向("不要票")).toMatchObject({ ok: false });
    expect(await 以(别的销售, () => 撤回开票申请(别的销售, 一))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 撤回开票申请(销售, 一))).toEqual({ ok: true });
    expect(await 以(销售, () => 撤回开票申请(销售, 一))).toEqual({ ok: false, error: 处理过话("已撤回") });
    await 提好({ amount: 6000 });
    expect(await prisma.entCustomerBilling.count({ where: { customerId: 客户id, kind: "抬头" } })).toBe(1);
  });
  it("卡片：带出抬头和付款方、标没合同、超过合同或到账只提醒", async () => {
    await 开(true); await 意向("要票");
    await 提好({ amount: 20000, payerName: "编造付款方" });
    const 卡 = await 以(销售, () => 读开票卡(销售, 项目id));
    expect(卡).toMatchObject({ 意向: "要票", 能改意向: true, 能提: false, 没合同: true, 抬头们: [{ name: "编造抬头公司", taxNo: "91000000TEST", invoiceKind: "专票", taxRate: 13 }], 付款方们: ["编造付款方"] });
    expect(卡!.申请们[0].提醒).toEqual(["超过到账金额"]);
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 15000, contractCurrency: "CNY" } }));
    const 再 = await 以(财务, () => 读开票卡(财务, 项目id));
    expect(再).toMatchObject({ 没合同: false, 能提: false });
    expect(再!.申请们[0].提醒).toEqual(["超过合同金额", "超过到账金额"]);
    expect(await 以(别的销售, () => 读开票卡(别的销售, 项目id))).toBeNull();
    const 挂 = await 以(销售, () => 读财务挂载({ me: 销售 as never, 规则: {} as never, org: null as never, p: { id: 项目id, customerId: 客户id } as never }));
    expect(挂.财务板块?.卡.开票申请?.意向).toBe("要票");
  });
});

describe("开票待办消息", () => {
  it("提申请的人自己也是财务：不发给他", async () => {
    await 开(true); await 意向("要票");
    开票列表财务.add(销售.id);
    try {
      await setSetting(可标已开票键, [财务.id, 销售.id]); 刷(); 忘掉企业版范围(); await 开(true);
      const id = await 提好();
      const 收 = async (u: 人) => (await 通知(u)).filter((n) => n.dedupeKey === `invoice-ask:${id}`).length;
      expect([await 收(销售), await 收(财务)]).toEqual([0, 1]);
    } finally { 开票列表财务.delete(销售.id); }
  });
});

describe("合同按状态认", () => {
  it("状态是作废的合同行不算数（哪怕没记作废时间），和付款阶段同一套", async () => {
    await 开(true); await 意向("要票");
    await 提好();
    await 看全部(() => prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 100, currency: "CNY", status: "作废", createdById: 财务.id } }));
    const 卡 = await 以(销售, () => 读开票卡(销售, 项目id));
    expect(卡!.没合同).toBe(true);
  });
});

describe("财务处理", () => {
  it("录发票时对上申请：变已开、抄票种税点、通知申请人；对过的不能再对；作废后回到待开", async () => {
    await 开(true); await 意向("要票");
    const 一 = await 提好();
    const 待办键 = `invoice-ask:${一}`;
    await 种消息(财务.id, 待办键);
    const r = await 录票(一);
    expect(r).toMatchObject({ ok: true });
    expect(await 读了(待办键)).toEqual([true]);
    const 票id = (r as { id: string }).id;
    expect(await 申请(一)).toMatchObject({ status: "已开", invoiceId: 票id, handledById: 财务.id });
    expect(await 看全部(() => prisma.entProjectInvoice.findUnique({ where: { id: 票id } }))).toMatchObject({ invoiceKind: "专票", taxRate: 13 });
    expect((await 通知(销售)).map((x) => x.title).join()).toContain("开好了");
    expect(await 录票(一, "A0002", 1)).toEqual({ ok: false, error: 处理过话("已开") });
    expect(await 看全部(() => prisma.entProjectInvoice.count())).toBe(1);
    expect(await 以(财务, () => 作废发票(财务, 票id, "开错了"))).toMatchObject({ ok: true });
    expect(await 申请(一)).toMatchObject({ status: "待开", invoiceId: null, handledById: null });
    expect(await 读了(待办键)).toEqual([false]); // 回到待开 = 又要办了
  });
  it("退回要写原因并通知；只有财务能退；退了能再提", async () => {
    await 开(true); await 意向("要票");
    const 一 = await 提好();
    expect(await 以(销售, () => 退回开票申请(销售, 一, "不行", T0))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 退回开票申请(财务, 一, " ", T0))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 退回开票申请(财务, 一, "税号不对", T0))).toEqual({ ok: true });
    expect(await 申请(一)).toMatchObject({ status: "已退回", returnReason: "税号不对", handledById: 财务.id });
    expect((await 通知(销售)).map((x) => x.body).join()).toContain("税号不对");
    expect(await 录票(一)).toEqual({ ok: false, error: 处理过话("已退回") });
    await 提好();
  });
});

describe("在途只一张（库里的约束）和改成不要票以后", () => {
  it("库里第二张待开写不进；两边同时提漏过先数那一步，给人话", async () => {
    await 开(true); await 意向("要票");
    await 提好();
    await expect(看全部(() => prisma.entInvoiceRequest.create({ data: { projectId: 项目id, title: "编造抬头公司", invoiceKind: "普票", amount: 1, currency: "CNY", byUserId: 销售.id } }))).rejects.toThrow();
    // 模拟另一个进程：先数那一步看过之后、自己插进去之前，别人那张落了库（用库里的触发器顶上别人那一笔）
    await prisma.entInvoiceRequest.deleteMany({ where: { projectId: 项目id } });
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t_race BEFORE INSERT ON "EntInvoiceRequest" WHEN NEW."note" = '撞上' BEGIN
      INSERT INTO "EntInvoiceRequest" ("id","projectId","title","invoiceKind","amount","currency","byUserId","updatedAt") VALUES ('other', NEW."projectId", 'x', '普票', 1, 'CNY', 'x', CURRENT_TIMESTAMP); END`);
    try { expect(await 提({ note: "撞上" })).toEqual({ ok: false, error: 已有在途话 }); }
    finally { await prisma.$executeRawUnsafe("DROP TRIGGER t_race"); }
  });
  it("票开了再改成不要票、作废那张票：申请不回到待开", async () => {
    await 开(true); await 意向("要票");
    const 一 = await 提好();
    const 票 = await 录票(一);
    if (!票.ok) throw new Error(票.error);
    expect(await 意向("不要票")).toEqual({ ok: true });
    expect(await 以(财务, () => 作废发票(财务, 票.id, "开错了"))).toMatchObject({ ok: true, 提醒: 不要票了话 });
    expect((await 申请(一))!.status).toBe("已开");
  });
});

describe("第三方付款方和旧票作废", () => {
  it("改成不要票后作废那张票：卡上写「票已作废」，不再写「已开」", async () => {
    await 开(true); await 意向("要票");
    const 一 = await 提好();
    const 票 = await 录票(一) as { ok: true; id: string };
    const 画 = async () => renderToStaticMarkup(createElement(InvoiceAskCard, { projectId: 项目id, 数据: (await 以(财务, () => 读开票卡(财务, 项目id)))! }));
    expect(await 画()).toContain("<b>已开</b>");
    await 意向("不要票");
    await 以(财务, () => 作废发票(财务, 票.id, "开错了"));
    const 页 = await 画();
    expect(页).toContain("<b>票已作废</b>");
    expect(页).not.toContain("<b>已开</b>");
  });
  it("申请行自己记付款方，这次没填就是空，不带上客户下记过的", async () => {
    await 开(true); await 意向("要票");
    const 一 = await 提好({ payerName: "编造付款方" });
    expect(await 申请(一)).toMatchObject({ payerName: "编造付款方" });
    await 以(销售, () => 撤回开票申请(销售, 一));
    const 二 = await 提好();
    expect(await 申请(二)).toMatchObject({ payerName: null });
    const 卡 = await 以(财务, () => 读开票卡(财务, 项目id));
    expect(Object.fromEntries(卡!.申请们.map((x) => [x.id, x.payerName]))).toEqual({ [一]: "编造付款方", [二]: null });
  });
  it("旧票作废时已有在途申请：旧申请不退回待开，告诉财务；在途只有一张", async () => {
    await 开(true); await 意向("要票");
    const 一 = await 提好();
    const 票 = await 录票(一) as { ok: true; id: string };
    // 作废时刻走系统钟，这张在途申请要记在它前面
    const 二单 = await 以(销售, () => 提开票申请(销售, 项目id, 表单({ amount: 6000 }), new Date(1_000_000_000_000)));
    const 二 = (二单 as { id: string }).id;
    expect(await 以(财务, () => 作废发票(财务, 票.id, "开错了"))).toMatchObject({ ok: true, 提醒: 已有新申请话 });
    expect(await 申请(一)).toMatchObject({ status: "已开", invoiceId: 票.id });
    expect(await 看全部(() => prisma.entInvoiceRequest.count({ where: { projectId: 项目id, status: "待开" } }))).toBe(1);
    const 卡 = await 以(财务, () => 读开票卡(财务, 项目id));
    expect(卡!.申请们.find((x) => x.id === 一)!.票已作废).toBe(true);
    expect((await 以(财务, () => 读待开申请们(财务)))!.map((x) => [x.id, x.提示])).toEqual([[二, 已有新申请话]]);
  });
});

describe("财务的开票处理列表", () => {
  it("财务看得到客户、项目、抬头、金额、付款方、申请人、提交时间；处理过的不在；别人和关着拿不到", async () => {
    await 开(true); await 意向("要票");
    const 一 = await 提好({ payerName: "编造付款方" });
    expect(await 以(财务, () => 读待开申请们(财务))).toEqual([{
      id: 一, projectId: 项目id, 客户: "编造客户一", 项目: "编造项目甲", title: "编造抬头公司", taxNo: "91000000TEST", amount: 5000, currency: "CNY",
      invoiceKind: "专票", taxRate: 13, payerName: "编造付款方", note: "编造备注", 申请人: "测试销售甲", createdAt: T0.toISOString(), 提示: null,
    }]);
    expect(await 以(销售, () => 读待开申请们(销售))).toBeNull();
    await 以(财务, () => 退回开票申请(财务, 一, "税号不对", T0));
    expect(await 以(财务, () => 读待开申请们(财务))).toEqual([]);
    await 开(false);
    expect(await 以(财务, () => 读待开申请们(财务))).toBeNull();
  });
});

describe("总开关关着", () => {
  it("不写意向和申请、录发票带着申请号也不理、挂载里没有卡", async () => {
    await 开(true); await 意向("要票");
    const 一 = await 提好();
    await 开(false);
    expect(await 意向("不要票")).toMatchObject({ ok: false });
    expect(await 提()).toMatchObject({ ok: false });
    expect(await 以(销售, () => 读开票卡(销售, 项目id))).toBeNull();
    const r = await 录票(一);
    expect(r).toMatchObject({ ok: true });
    expect(await 申请(一)).toMatchObject({ status: "待开", invoiceId: null });
    expect(await 看全部(() => prisma.entProjectInvoice.findUnique({ where: { id: (r as { id: string }).id } }))).toMatchObject({ invoiceKind: null, taxRate: null });
    await 以(财务, () => 作废发票(财务, (r as { id: string }).id, "开错了"));
    expect(await 申请(一)).toMatchObject({ status: "待开" });
  });
});

describe("表单上的「合同还能开」（T-1390）", () => {
  const 合同 = (contractAmount: number | null) => 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { contractAmount, contractCurrency: "CNY" } }));
  const 卡 = async () => (await 以(销售, () => 读开票卡(销售, 项目id)))!;
  beforeEach(async () => { await 开(true); await 写能力开关("multi-contract", false); 刷(); await 载入能力开关(); await 意向("要票"); });

  it("合同 10 万已开 8 万：还能开 2 万；超过照样能提交；在途 3 万要减掉", async () => {
    await 合同(100_000);
    expect(await 录票(undefined, "R0001", 80_000)).toMatchObject({ ok: true });
    expect((await 卡()).还能开).toEqual({ 数: 20_000, 币种: "CNY" });
    expect(await 提({ amount: 50_000 })).toMatchObject({ ok: true });
    expect((await 卡()).还能开).toEqual({ 数: 0, 币种: "CNY" });
  });

  it("有在途申请 3 万：还能开的数减掉它", async () => {
    await 合同(100_000);
    await 提好({ amount: 30_000 });
    expect((await 卡()).还能开).toEqual({ 数: 70_000, 币种: "CNY" });
  });

  it("没填合同金额：没有这个数", async () => {
    await 合同(null);
    expect((await 卡()).还能开).toBeNull();
  });
});
