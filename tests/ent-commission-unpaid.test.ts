/** 提成卡「还有多少没到账」（T-1398）。数据都是编的；时间从运行时刻推，不写日历日期 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 读坏: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
// 只有这一行用 总览收吗，拿它造读取出错
vi.mock("@/lib/project/finance-board/board-sum", async (原) => {
  const m = await 原<typeof import("@/lib/project/finance-board/board-sum")>();
  return { ...m, 总览收吗: async (id: string) => { if (mocks.读坏) throw new Error("编造的读取错误"); return m.总览收吗(id); } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 启用时间键 } from "@/lib/project/finance-board/settings";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";

let 项目id = "", 合同id = "";
/** 库里的建立时间走真实时钟，启用时刻只要一早一晚夹住它，不读今天 */
const 很早 = 1_700_000_000_000, 很晚 = 4_000_000_000_000;
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关(能力表.多合同, true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
const 读行 = () => 以谁的身份(mocks.user.id, async () => {
  const r = await 读项目详情(mocks.user as unknown as Parameters<typeof 读项目详情>[0], 项目id);
  const 卡 = r.种 === "有" ? r.props.p.提成 : undefined;
  expect(卡).toBeTruthy(); // 提成卡本身得在，「不出这行」才算数
  return 卡!.未到账 ?? null;
});
const 欠 = (...x: [string, number][]) => ({ 段: x.map(([币种, 金额]) => ({ 币种, 金额 })) });
const 收 = (amount: number, currency = "CNY", part: string | null = null) =>
  prisma.entProjectPayment.create({ data: { projectId: 项目id, amount, currency, part, paidAt: new Date(很早), confirmedAt: new Date(很早) } });
const 合同 = (amount: number, currency = "CNY", status = "生效") => prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount, currency, status } });
const 改合同 = (amount: number, currency = "CNY") => prisma.entProjectContract.update({ where: { id: 合同id }, data: { amount, currency } });

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await prisma.user.create({ data: { email: "s1@x", name: "测试销售", title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  mocks.user = { id: u.id, name: u.name, email: u.email, role: "SALES", title: "", avatar: null };
  await setSetting("business", { projectMode: true });
  await setSetting(启用时间键, new Date(很早).toISOString());
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: u.id } });
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "订单", node: "生产备货", contractAmount: 100000, contractCurrency: "CNY" } })).id;
  合同id = (await 合同(100000)).id;
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { mocks.读坏 = false; vi.restoreAllMocks(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("提成卡：还有多少没到账", () => {
  it("合同 10 万已收 4 万：还有 6 万", async () => {
    await 收(40000);
    expect(await 读行()).toEqual(欠(["CNY", 60000]));
  });
  it("收齐、多收：不出这行", async () => {
    await 收(40000);
    expect(await 读行()).toEqual(欠(["CNY", 60000]));
    await 收(60000);
    expect(await 读行()).toBeNull();
    await 收(5000);
    expect(await 读行()).toBeNull();
  });
  it("收了又退 1 万：没到账的数加回 1 万", async () => {
    const p = await 收(40000);
    await prisma.entRefund.create({ data: { projectId: 项目id, kind: "多收", paymentId: p.id, amount: 10000, currency: "CNY", status: "已确认", byUserId: mocks.user.id, confirmedAt: new Date(很早) } });
    expect(await 读行()).toEqual(欠(["CNY", 70000]));
  });
  it("外币合同：按合同币种写，不折算", async () => {
    await 改合同(10000, "USD");
    await 收(4000, "USD");
    expect(await 读行()).toEqual(欠(["USD", 6000]));
  });
  it("多份合同、不同币种：按币种各写一段，不相加", async () => {
    await 合同(5000, "USD");
    await 收(40000);
    expect(await 读行()).toEqual(欠(["CNY", 60000], ["USD", 5000]));
  });
  it("有一份作废：作废的不算", async () => {
    await 合同(30000, "CNY", "作废");
    expect(await 读行()).toEqual(欠(["CNY", 100000]));
  });
  it("没填合同金额：不出这行", async () => {
    expect(await 读行()).toEqual(欠(["CNY", 100000]));
    await prisma.entProjectContract.deleteMany({});
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: null } });
    expect(await 读行()).toBeNull();
  });
  it("财务板块没打开：不出这行", async () => {
    expect(await 读行()).toEqual(欠(["CNY", 100000]));
    await 开(false);
    expect(await 读行()).toBeNull();
  });
  it("看不到合同金额：只说还有款没到账（页面现在走不到，函数层测）", async () => {
    const { 读未到账 } = await import("@/lib/project/finance-board/commission-unpaid");
    await 收(40000);
    expect(await 以谁的身份(mocks.user.id, () => 读未到账(项目id, true))).toEqual({ 段: null });
  });
  it("提成已固定、已线下结清（已发放）：照样写", async () => {
    await prisma.entCommission.create({ data: { projectId: 项目id, fixedAt: new Date(很早), fixedOwnerId: mocks.user.id, fixedDeal: 100000, fixedTotal: 1000, fixedCurrency: "CNY" } });
    await 收(40000);
    expect(await 读行()).toEqual(欠(["CNY", 60000]));
    await prisma.project.update({ where: { id: 项目id }, data: { commissionOfflineSettledAt: new Date(很早) } });
    expect(await 读行()).toEqual(欠(["CNY", 60000]));
  });
  it("只有历史合同的老单不出这行；启用后加了钱只算加的那部分", async () => {
    expect(await 读行()).toEqual(欠(["CNY", 100000]));
    await setSetting(启用时间键, new Date(很晚).toISOString());
    expect(await 读行()).toBeNull();
    await prisma.entContractChange.create({ data: { projectId: 项目id, contractId: 合同id, kind: "改金额", status: "已生效", oldAmount: 100000, oldCurrency: "CNY", newAmount: 130000, newCurrency: "CNY", reason: "编造加量", byUserId: mocks.user.id } });
    await 改合同(130000);
    await 收(10000, "CNY", "新加的");
    expect(await 读行()).toEqual(欠(["CNY", 20000]));
  });

  it("转抵：新加 3 万、收 3 万、其中转抵 1 万给原来的，新加的还差 1 万", async () => {
    await setSetting(启用时间键, new Date(很晚).toISOString());
    await prisma.entContractChange.create({ data: { projectId: 项目id, contractId: 合同id, kind: "改金额", status: "已生效", oldAmount: 100000, oldCurrency: "CNY", newAmount: 130000, newCurrency: "CNY", reason: "编造加量", byUserId: mocks.user.id } });
    await 改合同(130000);
    const p = await 收(30000, "CNY", "新加的");
    await prisma.entProjectPayment.update({ where: { id: p.id }, data: { offsetAmount: 10000 } });
    expect(await 读行()).toEqual(欠(["CNY", 10000]));
  });
  it("转抵后又退款：退的先算在留给新加的那部分", async () => {
    await setSetting(启用时间键, new Date(很晚).toISOString());
    await prisma.entContractChange.create({ data: { projectId: 项目id, contractId: 合同id, kind: "改金额", status: "已生效", oldAmount: 100000, oldCurrency: "CNY", newAmount: 130000, newCurrency: "CNY", reason: "编造加量", byUserId: mocks.user.id } });
    await 改合同(130000);
    const p = await 收(30000, "CNY", "新加的");
    await prisma.entProjectPayment.update({ where: { id: p.id }, data: { offsetAmount: 10000 } });
    await prisma.entRefund.create({ data: { projectId: 项目id, kind: "多收", paymentId: p.id, amount: 5000, currency: "CNY", status: "已确认", byUserId: mocks.user.id, confirmedAt: new Date(很早) } });
    expect(await 读行()).toEqual(欠(["CNY", 15000]));
  });
  it("读这行出错：项目页照开，只是不出这行，记一条日志", async () => {
    expect(await 读行()).toEqual(欠(["CNY", 100000]));
    const 记 = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.读坏 = true;
    expect(await 读行()).toBeNull();
    expect(记).toHaveBeenCalledTimes(1);
  });
  it("商机阶段只填了合同金额、没签约：不出这行", async () => {
    await prisma.entProjectContract.deleteMany({});
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "商机", node: "方案敲定" } });
    expect(await 读行()).toBeNull();
  });
  for (const result of ["丢单", "异常状态"]) it(`${result}：财务没核留下多少不出这行，核了按留下的数算`, async () => {
    await 收(40000);
    await prisma.project.update({ where: { id: 项目id }, data: { result } });
    expect(await 读行()).toBeNull();
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, cancelStatus: "已核", cancelKeepAmount: 50000, cancelKeepCurrency: "CNY" } });
    expect(await 读行()).toEqual(欠(["CNY", 10000]));
  });
  it("审1：丢单、财务没核，但财务档案行已经在（确认过订单）：不出这行", async () => {
    await 收(40000);
    await prisma.project.update({ where: { id: 项目id }, data: { result: "丢单" } });
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, orderConfirmAt: new Date(很早) } });
    expect(await 读行()).toBeNull();
  });
});
