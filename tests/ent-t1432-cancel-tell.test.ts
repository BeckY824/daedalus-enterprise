/**
 * T-1432 订单取消 / 丢单后告诉该办的人：生产、发运先停；开票比留下的多告财务；要退的钱告负责人。数据都是编的，时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 看全部 } from "@/lib/team-scope";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import * as 货 from "@/packs/finance/lib/board/shipment-db";
import { 客户退回 } from "@/packs/finance/lib/board/shipment-return";
import { 内容版本 } from "@/packs/finance/lib/board/content-version";
import { 改项目节点 } from "@/app/(app)/projects/actions";
import { 建发票, 改发票, 作废发票, 确认回款 } from "@/packs/finance/lib/proof-db";
import * as 退动 from "@/packs/finance/ui/projects/id/finance/refund-actions";
import * as 平台 from "@/packs/finance/ui/projects/id/finance/platform-actions";
import { 取消后对一下 } from "@/packs/finance/lib/board/cancel-tell";
import { 执行项目合并 } from "@/lib/enterprise/project-merge";
import { 改项目 as 导入改项目, 读项目 } from "@/lib/enterprise-import/project-target";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 财二: 人, 生产: 人, 发运: 人, 项目id = "", 客户id = "";
const T0 = new Date(1_900_000_000_000);
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };
const 新项目 = async (名: string, 补: Record<string, unknown> = {}) => (await prisma.project.create({ data: { name: 名, customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY", ...补 } })).id;

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 财二 = await 造人("fin2", "SALES", "admin");
  生产 = await 造人("p1", "SALES", "admin"); 发运 = await 造人("y1", "SALES", "sales");
  开票列表财务.add(财务.id); 开票列表财务.add(财二.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id, 财二.id]);
  await setSetting(指定人键, { 生产: [生产.id], 发运: [发运.id] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = await 新项目("编造订单甲");
  await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "纠纷取消", sort: 0 } });
  忘掉企业版范围();
  await 开(true);
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await 记启用时间(new Date(0));
  invalidateSettingsCache();
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); 开票列表财务.delete(财二.id); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await prisma.$disconnect(); });

const 节点 = { phase: "订单", node: "生产备货" } as const;
const 取消 = async (id = 项目id) => expect(await 以(销售, () => 改项目节点(id, { ...节点, result: "异常状态" }, { categoryId: "dispute-cancel", 备注: "编造原因" }))).toMatchObject({ ok: true });
const 改回 = async () => expect(await 以(销售, () => 改项目节点(项目id, { ...节点, result: null }))).toMatchObject({ ok: true });
const 版 = async (id: string) => 内容版本(await 看全部(() => prisma.entShipment.findUniqueOrThrow({ where: { id } })));
const 申请 = async () => {
  const r = await 以(销售, () => 货.需要发货(销售, 项目id, { expectedDay: 北京日(T0), method: "叫车", address: "编造地址", receiverName: "收货甲", receiverPhone: "13900000009", content: "设备一套" }, T0));
  if (!r.ok) throw new Error(r.error);
  return r.id;
};
const 到已放行 = async () => {
  const id = await 申请(); const v1 = await 版(id);
  expect(await 以(生产, () => 货.货已备好(生产, id, v1, T0))).toEqual({ ok: true });
  const version = await 版(id);
  expect(await 以(财务, () => 货.放行发货(财务, id, { version, confirmUnjudged: true, verdict: "同意" }, T0))).toEqual({ ok: true });
  return id;
};
const 停 = (u: 人) => prisma.entNotice.findMany({ where: { userId: u.id, dedupeKey: { startsWith: "ship-stop:" } } });
const 信 = (头: "cancel-invoice" | "cancel-refund", id = 项目id) => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: `${头}:${id}:` } }, orderBy: { title: "asc" } });
const 未读给 = async (头: "cancel-invoice" | "cancel-refund", u: 人) => (await 信(头)).filter((x) => x.userId === u.id && !x.readAt).map((x) => x.title);
let 号 = 0;
const 票 = async (amount: number, currency = "CNY") => {
  const r = await 以(财务, () => 建发票(财务, 项目id, { amount, currency, invoiceDate: 北京日(T0), invoiceNo: `T${String(++号).padStart(4, "0")}` }));
  if (!r.ok) throw new Error(r.error);
  return r.id;
};
const 记到账 = async (amount: number, currency = "CNY") => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: T0, currency, amount, userId: 销售.id } })).id;
const 认 = async (id: string) => expect(await 以(财务, () => 确认回款(财务, id, T0, "cash"))).toMatchObject({ ok: true });
const 到账 = async (amount: number, currency = "CNY") => { const id = await 记到账(amount, currency); await 认(id); return id; };
const 核 = (keep: number, u: 人 = 财务) => 以(u, () => 退动.确认取消Action(项目id, keep === 0 ? { keep, 清掉: true } : { keep }));
const 核好 = async (keep: number) => expect(await 核(keep)).toEqual({ ok: true });
const 退款登 = async (paymentId: string, amount: number) => { expect(await 以(销售, () => 退动.发起退款Action(项目id, { paymentId, amount, currency: "CNY", reason: "编造原因" }))).toEqual({ ok: true }); return (await prisma.entRefund.findFirstOrThrow({ where: { projectId: 项目id, paymentId } })).id; };

describe("取消后叫停发货", () => {
  it.each(["待备货", "已备好", "待放行", "已放行", "已安排"])("%s 时取消：经手过的各收一条，旧请办标已读，单子状态不动，通知里没金额", async (status) => {
    const 单 = status === "待备货" ? await 申请() : await 到已放行();
    await prisma.entShipment.update({ where: { id: 单 }, data: { status } });
    await 取消();
    expect(await 停(生产)).toHaveLength(1);
    expect(await 停(发运)).toHaveLength(status === "待备货" ? 0 : 1);
    expect((await 停(生产))[0].title).toBe("项目「编造订单甲」取消了，先停下，不用再备货、叫车");
    expect(await prisma.entNotice.count({ where: { userId: { in: [生产.id, 发运.id] }, readAt: null, NOT: { dedupeKey: { startsWith: "ship-stop:" } } } })).toBe(0);
    expect((await 看全部(() => prisma.entShipment.findUniqueOrThrow({ where: { id: 单 } }))).status).toBe(status);
  });
  it("已发货后取消：发货的人和发运岗各收一条货在路上，生产不收（T-1880）", async () => {
    const 单 = await 到已放行();
    await prisma.entShipment.update({ where: { id: 单 }, data: { status: "已发货", shippedById: 管.id, shippedAt: T0 } });
    await 取消();
    const 话 = "项目「编造订单甲」取消了，货已经发出、还在路上，请和项目负责人定要不要追回";
    expect((await 停(发运)).map((x) => x.title)).toEqual([话]);
    expect((await 停(管)).map((x) => x.title)).toEqual([话]);
    expect(await 停(生产)).toEqual([]);
  });
  it.each(["签收", "客户退回"])("取消后这一批%s了：「货在路上」收起，别的批还在", async (做) => {
    const 一 = await 到已放行(), 发了 = { status: "已发货", shippedAt: T0 };
    await prisma.entShipment.update({ where: { id: 一 }, data: 发了 });
    const 二 = await 到已放行();
    await prisma.entShipment.update({ where: { id: 二 }, data: 发了 });
    await 取消();
    expect(await 以(销售, () => 做 === "签收" ? 货.签收(销售, 一, T0) : 客户退回(销售, 一, "编造退回", T0))).toMatchObject({ ok: true });
    expect((await 停(发运)).filter((x) => !x.readAt).map((x) => x.dedupeKey!.split(":")[1])).toEqual([二]);
  });
  it.each([["已签收", false], ["已发货", true]])("%s（客户退回过 %s）后取消：不发", async (status, 退) => {
    const 单 = await 到已放行();
    await prisma.entShipment.update({ where: { id: 单 }, data: { status, returnedAt: 退 ? T0 : null } });
    await 取消();
    expect([...(await 停(生产)), ...(await 停(发运))]).toEqual([]);
  });
  it("收过请备货后转成教练、名单里还有别人：取消时收过的都告诉停下（T-1527）", async () => {
    await setSetting(指定人键, { 财务: [财务.id, 财二.id], 生产: [生产.id, 财二.id], 发运: [发运.id] }); 刷(); 忘掉企业版范围(); await 载入能力开关();
    await 申请();
    await prisma.entMember.update({ where: { userId: 生产.id }, data: { bizRole: "coach" } }); 刷(); 忘掉企业版范围(); await 载入能力开关();
    await 取消();
    expect(await 停(生产)).toHaveLength(1);
    expect(await 停(财二)).toHaveLength(1);
  });
  it("没有发货单：什么都不发", async () => {
    await 取消();
    expect(await prisma.entNotice.count({ where: { userId: { in: [生产.id, 发运.id] } } })).toBe(0);
  });
  it("改回进行中不补发；再取消又收到一条", async () => {
    await 申请();
    await 取消();
    vi.setSystemTime(new Date(T0.getTime() + 1000));
    await 改回();
    expect(await 停(生产)).toHaveLength(1);
    vi.setSystemTime(new Date(T0.getTime() + 2000));
    await 取消();
    expect(await 停(生产)).toHaveLength(2);
  });
  it("取消后改成项目停滞、再取消：又收到一条；纠纷取消转作废不多发", async () => {
    await prisma.projectExceptionCategory.upsert({ where: { id: "stalled" }, update: {}, create: { id: "stalled", name: "项目停滞", sort: 1 } });
    const 改成 = async (n: number, result: "异常状态", categoryId: string) => {
      vi.setSystemTime(new Date(T0.getTime() + n * 1000));
      expect(await 以(销售, () => 改项目节点(项目id, { ...节点, result }, { categoryId, 备注: "编造原因" }))).toMatchObject({ ok: true });
    };
    await 申请();
    await 取消();
    await 改成(1, "异常状态", "stalled");
    expect(await 停(生产)).toHaveLength(1);
    await 改成(2, "异常状态", "dispute-cancel");
    expect(await 停(生产)).toHaveLength(2);
    // 取消着的换成作废，还是同一次取消
    await prisma.projectExceptionCategory.upsert({ where: { id: "void" }, update: {}, create: { id: "void", name: "作废", sort: 2 } });
    await 改成(3, "异常状态", "void");
    expect(await 停(生产)).toHaveLength(2);
  });
  it("财务板块关着：什么都不发", async () => {
    await 申请();
    await 开(false);
    await 取消();
    expect(await 停(生产)).toEqual([]);
    expect([...(await 信("cancel-invoice")), ...(await 信("cancel-refund"))]).toEqual([]);
  });
  it("导入改项目：已取消的单再导一次不多发；进行中的导成丢单只发一条", async () => {
    await 申请();
    const 导 = (node: string) => 看全部(() => prisma.$transaction(async (tx) => 导入改项目(tx, 项目id, { stage: node, status: "丢单" }, (await 读项目(tx, 项目id))!, T0.toISOString(), 管.id)));
    await 导("生产备货");
    expect((await 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 项目id } }))).result).toBe("丢单");
    expect(await 停(生产)).toHaveLength(1);
    vi.setSystemTime(new Date(T0.getTime() + 1000));
    await 导("物流运输");
    await 导("物流运输");
    expect(await 停(生产)).toHaveLength(1);
  });
  it("纠纷取消的单导入成丢单：还是同一次取消，不多发；类别清掉（T-1526）", async () => {
    await 申请();
    await 取消();
    vi.setSystemTime(new Date(T0.getTime() + 1000));
    await 看全部(() => prisma.$transaction(async (tx) => 导入改项目(tx, 项目id, { stage: "生产备货", status: "丢单" }, (await 读项目(tx, 项目id))!, T0.toISOString(), 管.id)));
    expect(await 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 项目id }, select: { result: true, exceptionCategoryId: true } }))).toEqual({ result: "丢单", exceptionCategoryId: null });
    expect(await 停(生产)).toHaveLength(1);
  });
  it("项目合并：带发货单的订单项目合并不了（只合线索），不发「先停下」", async () => {
    await 申请();
    const 另 = await 新项目("编造线索乙", { phase: "线索", node: "潜客培育", amount: 0, contractAmount: null });
    忘掉企业版范围();
    expect((await 以(管, () => 执行项目合并(prisma, 项目id, 另, 管 as never, { 已核未开票: true, 现在: T0 })) as { error?: string }).error).toContain("只有线索阶段的项目能合并");
    expect(await 停(生产)).toEqual([]);
  });
});

describe("开票超出告财务、要退的钱告负责人", () => {
  it("全额退款、票 5,000：财务各一条写多 5,000；作废后标已读", async () => {
    await 到账(5000);
    const 一 = await 票(5000);
    await 取消();
    await 核好(0);
    const 话 = "项目「编造订单甲」已开票比留下的多 ¥5,000，请作废或开红字";
    expect(await 未读给("cancel-invoice", 财务)).toEqual([话]);
    expect(await 未读给("cancel-invoice", 财二)).toEqual([话]);
    expect(await 以(财务, () => 作废发票(财务, 一, "开错了", T0))).toMatchObject({ ok: true });
    expect(await 未读给("cancel-invoice", 财务)).toEqual([]);
  });
  it("改发票金额改到不再超出：标已读", async () => {
    await 到账(5000);
    const 一 = await 票(5000);
    await 取消();
    await 核好(3000);
    expect(await 未读给("cancel-invoice", 财务)).toHaveLength(1);
    const r = await 以(财务, () => 改发票(财务, 一, { amount: 3000, currency: "CNY", invoiceDate: 北京日(T0), invoiceNo: "T9999", amountReason: "金额录错了" }));
    expect((r as { error?: string }).error).toBeUndefined();
    expect(await 未读给("cancel-invoice", 财务)).toEqual([]);
  });
  it("留下 3,000、票 3,000：不发", async () => {
    await 到账(3000);
    await 票(3000);
    await 取消();
    await 核好(3000);
    expect([...(await 信("cancel-invoice")), ...(await 信("cancel-refund"))]).toEqual([]);
  });
  it("核完留下 0、到账 5,000：负责人一条；第二笔 2,000 确认后写新合计；登记够数后标已读", async () => {
    const p = await 到账(5000);
    const 二 = await 记到账(2000);
    // 还有没确认的到账不给核：先核，再记第二笔
    await prisma.entProjectPayment.delete({ where: { id: 二 } });
    await 取消();
    await 核好(0);
    expect(await 未读给("cancel-refund", 销售)).toEqual(["项目「编造订单甲」还有 ¥5,000 要退，请登记退款"]);
    const q = await 到账(2000);
    expect(await 未读给("cancel-refund", 销售)).toEqual(["项目「编造订单甲」还有 ¥7,000 要退，请登记退款"]);
    const 退 = (paymentId: string, amount: number) => 以(销售, () => 退动.发起退款Action(项目id, { paymentId, amount, currency: "CNY", reason: "编造原因" }));
    expect(await 退(p, 5000)).toEqual({ ok: true });
    expect(await 退(q, 2000)).toEqual({ ok: true });
    expect(await 未读给("cancel-refund", 销售)).toEqual([]);
  });
  it("确认退款那一刻也查票", async () => {
    const p = await 到账(5000);
    await 取消();
    await 核好(0);
    await prisma.entProjectInvoice.create({ data: { projectId: 项目id, amount: 800, currency: "CNY", invoiceDate: T0, invoiceNo: "T8000", createdById: 财务.id } });
    expect(await 以(销售, () => 退动.发起退款Action(项目id, { paymentId: p, amount: 5000, currency: "CNY", reason: "编造原因" }))).toEqual({ ok: true });
    const 单 = await prisma.entRefund.findFirstOrThrow({ where: { projectId: 项目id } });
    expect(await 以(财务, () => 退动.确认退款(单.id))).toMatchObject({ ok: true });
    expect(await 未读给("cancel-invoice", 财务)).toEqual(["项目「编造订单甲」已开票比留下的多 ¥800，请作废或开红字"]);
  });
  it("美元到账、人民币票：各按各的币种比", async () => {
    await 到账(1000, "USD");
    await 票(500);
    await 取消();
    await 核好(0);
    expect(await 未读给("cancel-invoice", 财务)).toEqual(["项目「编造订单甲」已开票比留下的多 ¥500，请作废或开红字"]);
    expect(await 未读给("cancel-refund", 销售)).toEqual(["项目「编造订单甲」还有 USD 1,000 要退，请登记退款"]);
  });
  it("两位财务同时点核：同一个人只收一条", async () => {
    await 到账(5000);
    await 票(5000);
    await 取消();
    mocks.user = { ...财务 };
    await Promise.all([核(0, 财务), 核(0, 财二)]);
    await 取消后对一下(项目id);
    expect(await 未读给("cancel-invoice", 财务)).toHaveLength(1);
    expect(await 未读给("cancel-refund", 销售)).toHaveLength(1);
  });
  it("财务名单没人能收：发系统管理员", async () => {
    await 到账(5000);
    await 取消();
    await 核好(0);
    await prisma.entProjectInvoice.create({ data: { projectId: 项目id, amount: 800, currency: "CNY", invoiceDate: T0, invoiceNo: "T8001", createdById: 财务.id } });
    开票列表财务.delete(财务.id); 开票列表财务.delete(财二.id);
    await setSetting(可标已开票键, []); invalidateSettingsCache();
    await 取消后对一下(项目id, T0);
    expect(await 信("cancel-invoice")).toEqual([]);
    expect((await prisma.entNotice.findMany({ where: { title: "财务名单里还没有人，发给财务的提醒没人收" } })).map((x) => x.userId)).toEqual([管.id]);
  });
  it("平台单：取消后批次确认到账，不发「要退」", async () => {
    const id = await 新项目("编造平台单", { contractAmount: null });
    忘掉企业版范围();
    expect(await 以(销售, () => 平台.标平台单Action(id, true))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 平台.填订单金额Action(id, { amount: 20, currency: "CNY" }))).toMatchObject({ ok: true });
    const 批 = await 以(财务, () => 平台.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: [id] })) as { ok: true; id: string };
    expect(批).toMatchObject({ ok: true });
    await 取消(id);
    expect(await 以(财务, () => 平台.确认平台单取消Action(id, { keep: 0, 清掉: true }))).toMatchObject({ ok: true });
    const r = await 以(财务, () => 平台.登记到账Action(批.id, { amount: 18, currency: "CNY", paidAt: 北京日(T0), 看到笔数: 0 })) as { ok: true; id: string };
    expect((r as { error?: string }).error).toBeUndefined();
    expect(await 以(财务, () => 平台.确认到账Action(r.id))).toMatchObject({ ok: true });
    expect(await 信("cancel-refund", id)).toEqual([]);
  });
});

describe("分几步办、改回、平台单改数", () => {
  it("两笔到账只登记了一笔退款：剩 2,000 没退，负责人还要有一条未读", async () => {
    const p = await 到账(5000); await 到账(2000); await 取消(); await 核好(0);
    expect(await 未读给("cancel-refund", 销售)).toHaveLength(1);
    await 退款登(p, 5000);
    expect(await 未读给("cancel-refund", 销售)).toHaveLength(1);
  });
  it("两张票只作废一张：还多 3,000，财务还要有一条未读", async () => {
    await 到账(8000); const 一 = await 票(5000); await 票(3000); await 取消(); await 核好(0);
    expect(await 未读给("cancel-invoice", 财二)).toHaveLength(1);
    expect(await 以(财务, () => 作废发票(财务, 一, "开错了", T0))).toMatchObject({ ok: true });
    expect(await 未读给("cancel-invoice", 财二)).toHaveLength(1);
  });
  it("核完改回进行中：叫作废票、叫退款的要标已读", async () => {
    await 到账(5000); await 票(5000); await 取消(); await 核好(0);
    await 改回();
    expect([await 未读给("cancel-invoice", 财务), await 未读给("cancel-refund", 销售)]).toEqual([[], []]);
  });
  it("看过、改回、再取消再核同样金额：要再提醒", async () => {
    await 到账(5000); await 票(5000); await 取消(); await 核好(0);
    await prisma.entNotice.updateMany({ data: { readAt: T0 } });
    await 改回(); vi.setSystemTime(new Date(T0.getTime() + 60000));
    await 取消(); await 核好(0);
    expect([(await 未读给("cancel-invoice", 财务)).length, (await 未读给("cancel-refund", 销售)).length]).toEqual([1, 1]);
  });
  it("平台单改留下：3,000 改 0，票 3,000 要告诉财务", async () => {
    const id = await 新项目("编造平台单", { contractAmount: null }); 忘掉企业版范围();
    expect(await 以(销售, () => 平台.标平台单Action(id, true))).toMatchObject({ ok: true });
    expect(await 以(销售, () => 平台.填订单金额Action(id, { amount: 5000, currency: "CNY" }))).toMatchObject({ ok: true });
    const 批 = await 以(财务, () => 平台.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: [id] })); expect(批).toMatchObject({ ok: true });
    await prisma.entProjectInvoice.create({ data: { projectId: id, amount: 3000, currency: "CNY", invoiceDate: T0, invoiceNo: "T7001", createdById: 财务.id } });
    await 取消(id);
    expect(await 以(财务, () => 平台.确认平台单取消Action(id, { keep: 3000, currency: "CNY" }))).toMatchObject({ ok: true });
    expect(await 信("cancel-invoice", id)).toEqual([]);
    expect(await 以(财务, () => 平台.改平台单留下金额Action(id, { keep: 0, 清掉: true, 看到留下: 3000 }))).toMatchObject({ ok: true });
    expect((await 信("cancel-invoice", id)).filter((x) => !x.readAt).length).toBeGreaterThan(0);
    expect(await 以(财务, () => 平台.改平台单留下金额Action(id, { keep: 3000, currency: "CNY", 看到留下: 0 }))).toMatchObject({ ok: true });
    expect((await 信("cancel-invoice", id)).filter((x) => !x.readAt)).toEqual([]);
  });
});
