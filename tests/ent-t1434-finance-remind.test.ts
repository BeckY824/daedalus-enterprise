/** T-1434 财务的提醒：底价低于参考底价、提成算定后订单取消。数据都是编的，时钟注入 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => ({ user: mocks.user }) }) }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 看全部 } from "@/lib/team-scope";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 填结算, 确认结算 } from "@/packs/finance/lib/settle-write";
import { 存项目底价 } from "@/packs/finance/lib/commission-db";
import { 改项目节点 } from "@/app/(app)/projects/actions";
import { 读付款阶段卡 } from "@/packs/finance/lib/board/stage-card";
import { 读退款卡 } from "@/packs/finance/lib/board/refund-card";
import { 读合同付足 } from "@/packs/finance/lib/board/contract-paid";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 项目id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
let 秒 = 0;
const 时 = () => new Date(T0 + ++秒 * 1000);
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关("finance-proof", true); await 写能力开关("invoice-by-amount", true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", contractAmount: 1000, contractCurrency: "CNY" } })).id;
  await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "纠纷取消", sort: 0 } });
  忘掉企业版范围();
  await 开(true);
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 参考价 = (价: number, 币 = "CNY", 汇率?: Record<string, number>) => {
  const data = { suggestedPrice: 价, suggestedCurrency: 币, compareRates: 汇率 ? JSON.stringify(汇率) : null };
  return prisma.entProjectFinance.upsert({ where: { projectId: 项目id }, update: data, create: { projectId: 项目id, ...data } });
};
const 填 = async (底价: number | null | undefined, 币种 = "CNY") => expect(await 以(财务, () => 填结算(财务, 项目id, { 结算金额: 1000, 币种, 底价 }, 时()))).toMatchObject({ ok: true });
const 确认 = async (底价: number | null) => expect(await 以(财务, () => 确认结算(财务, 项目id, { 结算金额: 1000, 币种: "CNY", 底价 }, 时()))).toMatchObject({ ok: true });
const 条 = (头: string) => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: 头 } }, orderBy: { createdAt: "asc" } });
const 底价条 = () => 条(`base-low:${项目id}:`);
const 未读 = async () => (await 底价条()).filter((n) => !n.readAt).length;

describe("底价低于参考底价提醒财务", () => {
  it("填结算再确认：财务（点确认的本人）一条，不写价钱，确认成功", async () => {
    await 参考价(800);
    await 填(700);
    await 确认(700);
    const 们 = await 底价条();
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ userId: 财务.id, kind: "财务待办", title: "项目「编造订单一」算提成的底价低于参考底价，请核对" });
    expect(们[0]!.body ?? "").toBe("");
  });
  it("项目页补底价也发；改高到不低就标已读", async () => {
    await 参考价(800);
    expect(await 以(财务, () => 存项目底价(财务, 项目id, 700, 时()))).toMatchObject({ ok: true });
    expect(await 未读()).toBe(1);
    await 填(900);
    expect(await 未读()).toBe(0);
  });
  it("底价清空：旧条标已读", async () => {
    await 参考价(800);
    await 填(700);
    expect(await 未读()).toBe(1);
    await 填(null);
    expect(await 未读()).toBe(0);
  });
  it("确认时才比：填结算之后财务才录参考底价，确认这一下发", async () => {
    await 填(700);
    await 参考价(800);
    expect(await 底价条()).toHaveLength(0);
    await 确认(700);
    expect(await 未读()).toBe(1);
  });
  it.each([["等于", 800, 800], ["高于", 900, 800], ["没填参考底价", 700, null], ["没填底价", null, 800]] as const)("%s：不发", async (_名, 底价, 参) => {
    if (参 != null) await 参考价(参);
    await 填(底价);
    await 确认(底价);
    expect(await 底价条()).toHaveLength(0);
  });
  it("两种币有汇率：折算后比", async () => {
    await 参考价(100, "USD", { USD: 7 });
    await 填(600);
    expect(await 未读()).toBe(1);
    await 填(800);
    expect(await 未读()).toBe(0);
  });
  it("两种币没汇率：不发，填结算照常成功", async () => {
    await 参考价(100, "USD");
    await 填(1);
    expect(await 底价条()).toHaveLength(0);
  });
  it("财务板块关着：不发", async () => {
    await 开(false);
    await 参考价(800);
    await 填(700);
    expect(await 底价条()).toHaveLength(0);
  });
});

describe("提成算定后订单取消提醒财务", () => {
  const 节点 = { phase: "订单", node: "生产备货" } as const;
  const 取消 = async () => expect(await 以(销售, () => 改项目节点(项目id, { ...节点, result: "异常状态" }, { categoryId: "dispute-cancel", 备注: "编造的取消原因" }))).toMatchObject({ ok: true });
  const 丢单 = async () => expect(await 以(销售, () => 改项目节点(项目id, { phase: "商机", node: "签订合同", result: "丢单" }, { 备注: "编造的丢单原因" }))).toMatchObject({ ok: true });
  const 改回 = async () => expect(await 以(销售, () => 改项目节点(项目id, { ...节点, result: null }))).toMatchObject({ ok: true });
  const 算定 = () => { const data = { basePrice: 700, fixedAt: new Date(T0), fixedTotal: 30 }; return prisma.entCommission.upsert({ where: { projectId: 项目id }, update: data, create: { projectId: 项目id, ...data } }); };
  const 提成条 = () => 条(`commission-cancel:${项目id}:`);
  const 提成 = () => prisma.entCommission.findUnique({ where: { projectId: 项目id } });
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0); });
  afterEach(() => { vi.useRealTimers(); });
  const 过一会 = () => vi.setSystemTime(Date.now() + 60_000);

  it("算定后取消：财务一条，提成一分不变；改回标已读，再取消又收到一条", async () => {
    await 算定();
    const 原 = await 提成();
    await 取消();
    let 们 = await 提成条();
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ userId: 财务.id, kind: "财务待办", title: "项目「编造订单一」取消了，提成已经算定；如果已经发过，请处理", readAt: null });
    expect(await 提成()).toEqual(原);
    过一会(); await 改回();
    expect((await 提成条())[0]!.readAt).not.toBeNull();
    过一会(); await 取消();
    们 = await 提成条();
    expect(们).toHaveLength(2);
    expect(们.filter((n) => !n.readAt)).toHaveLength(1);
  });
  const 回商机 = () => 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "签订合同" } }));
  it("丢单也发", async () => {
    await 回商机();
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { commissionOfflineSettledAt: new Date(T0) } }));
    await 丢单();
    expect(await 提成条()).toHaveLength(1);
  });
  it("已取消转丢单不再发", async () => {
    await 算定();
    await 取消();
    await 回商机(); 过一会(); await 丢单();
    expect(await 提成条()).toHaveLength(1);
  });
  it("线下已结清：说线下结清", async () => {
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { commissionOfflineSettledAt: new Date(T0) } }));
    await 取消();
    expect((await 提成条()).map((n) => n.title)).toEqual(["项目「编造订单一」取消了，提成已在线下结清，请处理"]);
  });
  it("没算定、没结清：不发", async () => {
    await 取消();
    expect(await 提成条()).toHaveLength(0);
  });
  it("财务板块关着：不发", async () => {
    await 开(false);
    await 算定();
    await 取消();
    expect(await 提成条()).toHaveLength(0);
  });
});

describe("结算比合同少、客户按合同付足", () => {
  // 合同 1000；结算 900
  const 收 = async (amount: number, part: string | null = null) => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "CNY", amount, userId: 销售.id, confirmedAt: new Date(T0), part } })).id;
  const 结 = async (币种 = "CNY") => {
    const 入 = { 结算金额: 900, 币种, 底价: null };
    expect(await 以(财务, () => 填结算(财务, 项目id, 入, 时()))).toMatchObject({ ok: true });
    expect(await 以(财务, () => 确认结算(财务, 项目id, 入, 时()))).toMatchObject({ ok: true });
  };
  const 阶段 = async () => (await 以(财务, () => 读付款阶段卡(财务, 项目id)))?.币们.find((b) => b.币种 === "CNY");
  const 退卡 = async () => (await 以(财务, () => 读退款卡(财务, 项目id)))?.合同付足;

  it.each([["收够合同数", 1000, false], ["收得比合同还多", 1050, true]] as const)("%s：两张卡都带上", async (_名, 额, 还多) => {
    await 收(额);
    await 结();
    expect(await 阶段()).toMatchObject({ 多收: { 金额: 额 - 900 }, 合同付足: { 额: 100, 还多 } });
    expect(await 退卡()).toEqual({ CNY: { 额: 100, 还多 } });
  });
  it("合同没付足：多收照有，不写这句", async () => {
    await 收(950);
    await 结();
    expect(await 阶段()).toMatchObject({ 多收: { 金额: 50 } });
    expect((await 阶段())!.合同付足).toBeUndefined();
    expect(await 退卡()).toBeUndefined();
  });
  it("退过一部分、剩下不到合同数：不写", async () => {
    const id = await 收(1000);
    await 结();
    await prisma.entRefund.create({ data: { projectId: 项目id, paymentId: id, kind: "退多付", amount: 50, currency: "CNY", status: "已确认", reason: "编造原因", byUserId: 财务.id } });
    expect((await 阶段())!.合同付足).toBeUndefined();
    expect(await 退卡()).toBeUndefined();
  });
  it("没结算、撤销结算确认后：没有", async () => {
    await 收(1050);
    expect((await 阶段())!.合同付足).toBeUndefined();
    await 结();
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "待确认" } }));
    expect((await 阶段())!.合同付足).toBeUndefined();
  });
  it("结算和合同不是一种币：不写、不折算", async () => {
    await 收(1000);
    await 结("USD");
    expect(await 退卡()).toBeUndefined();
    expect((await 阶段())?.合同付足).toBeUndefined();
  });
  it("平台单、取消核过留下多少的：不写", async () => {
    await 收(1000);
    await 结();
    const 读 = () => 看全部(() => 读合同付足(prisma as never, 项目id));
    expect(await 读()).toHaveProperty("CNY");
    await prisma.entProjectFinance.upsert({ where: { projectId: 项目id }, update: { cancelStatus: "已核", cancelKeepAmount: 500 }, create: { projectId: 项目id, cancelStatus: "已核", cancelKeepAmount: 500 } });
    expect(await 读()).toEqual({});
    await prisma.entProjectFinance.update({ where: { projectId: 项目id }, data: { cancelStatus: null, platformOrder: true } });
    expect(await 读()).toEqual({});
  });
  it("丢单了、财务还没核留下多少：不写", async () => {
    await 收(1000);
    await 结();
    const 读 = () => 看全部(() => 读合同付足(prisma as never, 项目id));
    expect(await 读()).toHaveProperty("CNY");
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { result: "丢单" } }));
    expect(await 读()).toEqual({});
  });
  it("合同有两种币、只付足了一种：不写", async () => {
    await 写能力开关("multi-contract", true);
    await 开(true);
    const 约 = (amount: number, currency: string) => prisma.entProjectContract.create({ data: { projectId: 项目id, amount, currency, status: "生效" } });
    await 约(1000, "CNY");
    await 收(1000);
    await 结();
    const 读 = () => 看全部(() => 读合同付足(prisma as never, 项目id));
    expect(await 读()).toHaveProperty("CNY");
    await 约(500, "USD");
    expect(await 读()).toEqual({});
  });
  it("老单分两份算的：不写", async () => {
    await 记启用时间(new Date(T0 + 天 * 100));
    invalidateSettingsCache();
    await 收(1000);
    await 结();
    expect(await 看全部(() => 读合同付足(prisma as never, 项目id))).toHaveProperty("CNY");
    await 收(10, "新加的");
    expect(await 看全部(() => 读合同付足(prisma as never, 项目id))).toEqual({});
  });
});
