/**
 * 财务页「总览」（T-1056 界面-09）：定稿「二之二」验算表里的行造数对上合计、老单两栏不重复、缺汇率 / 没填金额计数、销售读到 null；
 * 销售订单号谁能填、别人改过就拒。测试数据都是编的；时间用注入的固定毫秒数。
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
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { 读财务总览, type 额 } from "@/lib/project/finance-board/board-sum";
import { 付款情况 } from "@/lib/project/finance-board/stage-view-db";
import { 放行摆数们 } from "@/lib/project/finance-board/shipment-amounts";
import { 阶段话 } from "@/lib/project/finance-board/stage-db";
import { 存销售订单号Action } from "@/app/(app)/invoicing/board/order-no-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 别人: 人, 财务: 人, 管: 人, 客户id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000;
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
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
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
const 段 = (projectId: string, sort: number, amount: number, 补: Record<string, unknown> = {}) => prisma.entPaymentStage.create({ data: { projectId, sort, name: `第${sort}段`, amount, currency: "CNY", ...补 } });
const 读 = async () => { 忘掉企业版范围(); const d = await 以(财务, () => 读财务总览(mocks.user as never)); expect(d).not.toBeNull(); return d!; };
const 三 = (x: { 应收: number; 已收: number; 余额: number }) => [x.应收, x.已收, x.余额];
const 行 = async (id: string) => (await 读()).客户.flatMap((c) => c.单).find((x) => x.id === id)!;

describe("验算表对上页面合计", () => {
  it("100 分 30/60/10 收 90：余 10，尾款单列；各段到没到、开没开", async () => {
    const p = await 单(); await 合同(p, 100);
    await 段(p, 1, 30, { beforeShip: true }); await 段(p, 2, 60, { beforeShip: true }); await 段(p, 3, 10, { days: 30, triggerEvent: "验收" });
    await 到账(p, 90);
    const d = await 读();
    expect(三(d.启用后)).toEqual([100, 90, 10]);
    expect(d.尾款未收).toBe(10);
    const x = await 行(p);
    expect(x.段.map((s) => [s.到账, s.开票, s.应收日])).toEqual([["已到", "未开", "—"], ["已到", "未开", "—"], ["未到", "未开", "验收后 30 天"]]);
  });
  it("质保金单列", async () => {
    const p = await 单(); await 合同(p, 100);
    await 段(p, 1, 90); await 段(p, 2, 10, { retention: true }); await 到账(p, 90);
    const d = await 读();
    expect([d.尾款未收, d.质保金未收]).toEqual([0, 10]);
  });
  it("合同全作废还没重签：尾款、质保金都不算欠着，段上写「合同已作废」；重签后照旧算", async () => {
    const a = await 单();
    await 段(a, 1, 90); await 段(a, 2, 10, { retention: true });
    const 旧 = await 合同(a, 100);
    expect(await 读()).toMatchObject({ 尾款未收: 90, 质保金未收: 10 });
    await prisma.entProjectContract.update({ where: { id: 旧.id }, data: { status: "已作废", voidedAt: 今 } });
    expect(await 读()).toMatchObject({ 尾款未收: 0, 质保金未收: 0 });
    expect((await 行(a)).段.map((s) => [s.到账, s.开票])).toEqual([["合同已作废", null], ["合同已作废", null]]);
    await 合同(a, 100);
    expect(await 读()).toMatchObject({ 尾款未收: 90, 质保金未收: 10 });
  });
  it("改成 80 退款前 / 退 10 以后", async () => {
    const p = await 单(); await 合同(p, 80); const 款 = await 到账(p, 90);
    let d = await 读();
    expect([...三(d.启用后), d.预收]).toEqual([80, 90, 0, 10]);
    await prisma.entRefund.create({ data: { projectId: p, kind: "多收", paymentId: 款.id, amount: 10, currency: "CNY", status: "已确认", byUserId: 销售.id } });
    d = await 读();
    expect([...三(d.启用后), d.预收]).toEqual([80, 80, 0, 0]);
  });
  it("收 30 后取消核过：应收 0，待退 30", async () => {
    const p = await 单({ result: "异常状态" }); await 合同(p, 100); await 到账(p, 30);
    await prisma.entProjectFinance.create({ data: { projectId: p, cancelStatus: "已核" } });
    const d = await 读();
    expect([...三(d.启用后), d.预收]).toEqual([0, 30, 0, 30]);
  });
  it("1 万美元分两笔收齐：汇率差 400；只收 3000：余 49000、汇率差 -300", async () => {
    const p = await 单({ currency: "USD" }); await 合同(p, 10000, "USD"); await 汇率(p, 7);
    await 到账(p, 3000, { currency: "USD", fxRate: 7.1 });
    let d = await 读();
    expect([...三(d.启用后), d.汇率差]).toEqual([70000, 21300, 49000, -300]);
    await 到账(p, 7000, { currency: "USD", fxRate: 6.9 });
    d = await 读();
    expect([...三(d.启用后), d.汇率差]).toEqual([70000, 69600, 0, 400]);
    expect(d.原币).toEqual([{ 币种: "USD", 应收: 10000, 已收: 10000, 余额: 0 }]);
  });
  it("合同 100 结算 95 收 95：不再催", async () => {
    const p = await 单({ settleAmount: 95, settleCurrency: "CNY", settleStatus: "已确认" }); await 合同(p, 100); await 到账(p, 95);
    expect(三((await 读()).启用后)).toEqual([95, 95, 0]);
  });
  it("老单 100 加补充 20 收到 20：两栏不重复", async () => {
    const p = await 单({ signDate: 前 }); await 合同(p, 100, "CNY", 前); await 合同(p, 20, "CNY", 今, "补充协议");
    await prisma.entContractChange.create({ data: { projectId: p, status: "已生效", kind: "补充协议", oldAmount: null, newAmount: 20, newCurrency: "CNY", reason: "编造原因", byUserId: 销售.id } as never });
    await 到账(p, 20, { part: "新加的" });
    const d = await 读();
    expect(三(d.启用后)).toEqual([20, 20, 0]);
    expect(三(d.历史未核)).toEqual([100, 0, 100]);
  });
  it("平台单没进批次：列平台待结算、算进应收、不算欠款；客户小计只另列订单金额", async () => {
    const p = await 单();
    await prisma.entProjectFinance.create({ data: { projectId: p, platformOrder: true, orderAmount: 10, orderCurrency: "CNY" } });
    const d = await 读();
    expect(三(d.启用后)).toEqual([10, 0, 0]);
    expect(d.平台待结算).toEqual([{ 币种: "CNY", 金额: 10 }]);
    expect([d.客户[0].应收, d.客户[0].平台订单]).toEqual([0, [{ 币种: "CNY", 金额: 10 }]]);
  });
  it("平台批次订单 20 到账 18", async () => {
    const p = await 单();
    await prisma.entProjectFinance.create({ data: { projectId: p, platformOrder: true, orderAmount: 20, orderCurrency: "CNY" } });
    const 批 = await prisma.entPlatformSettle.create({ data: { platform: "编造平台", currency: "CNY", createdById: 财务.id, items: { create: { projectId: p, orderAmount: 20 } } } as never });
    await prisma.entPlatformReceipt.create({ data: { settleId: 批.id, amount: 18, currency: "CNY", paidAt: 今, confirmedAt: 今, createdById: 财务.id } as never });
    const d = await 读();
    expect(三(d.启用后)).toEqual([20, 18, 0]);
    expect((await 行(p)).平台).toEqual({ 订单金额: { 币种: "CNY", 金额: 20 }, 批: "未结清" });
  });
});

describe("没算进来的、谁能看", () => {
  it("打开前登记还没确认的回款，单子在历史未核里：签过的老单、没签约的单都在", async () => {
    const 旧 = new Date(T0 - 5 * 天);
    const 签过 = await 单({ name: "编造订单丙", signDate: 旧 }); await 合同(签过, 1000, "CNY", 旧);
    const 没签 = await 单({ name: "编造订单丁", phase: "商机", node: "首款到账", signDate: null, contractAmount: 800, contractCurrency: "CNY" });
    await prisma.projectNodeLog.deleteMany({ where: { projectId: 没签 } });
    // 没签约又已经丢掉的：没有应收，不带进来
    const 丢了 = await 单({ name: "编造订单戊", phase: "商机", node: "首款到账", signDate: null, contractAmount: 500, contractCurrency: "CNY", result: "丢单" });
    await prisma.projectNodeLog.deleteMany({ where: { projectId: 丢了 } });
    for (const id of [签过, 没签, 丢了]) await 到账(id, 100, { confirmedAt: null, createdAt: 旧 });
    const d = await 读();
    expect(三(d.历史未核)).toEqual([1800, 0, 1800]);
    expect(三(d.启用后)).toEqual([0, 0, 0]);
    expect((await 行(没签)).老).not.toBeNull();
  });

  it("旧款单：项目停滞的照样列，作废的不列；打开后又确认过新款的，整单算启用后", async () => {
    await prisma.projectExceptionCategory.createMany({ data: [{ id: "stalled", name: "项目停滞" }, { id: "void", name: "作废" }] });
    const 旧 = new Date(T0 - 5 * 天);
    const 商机单 = async (name: string, 补: Record<string, unknown> = {}) => {
      const id = await 单({ name, phase: "商机", node: "方案敲定", signDate: null, contractAmount: 800, contractCurrency: "CNY", createdAt: 旧, ...补 });
      await prisma.projectNodeLog.deleteMany({ where: { projectId: id } });
      await 到账(id, 100, { confirmedAt: null, createdAt: 旧 });
      return id;
    };
    const 停滞 = await 商机单("编造订单己", { result: "异常状态", exceptionCategoryId: "stalled" });
    const 作废 = await 商机单("编造订单庚", { result: "异常状态", exceptionCategoryId: "void" });
    expect([!!(await 行(停滞)), !!(await 行(作废))]).toEqual([true, false]);
    const 前 = await 读();
    expect([三(前.启用后), 三(前.历史未核)]).toEqual([[0, 0, 0], [800, 0, 800]]);
    const 新款 = await 商机单("编造订单辛"); await 到账(新款, 200, { createdAt: 今 }); // 库的默认登记时间走真钟，这里要写明是打开后
    const 后 = await 读();
    expect([三(后.启用后), 三(后.历史未核)]).toEqual([[800, 200, 600], [800, 0, 800]]);
  });
  it("缺汇率、没填金额分别计数，不当 0", async () => {
    const a = await 单({ currency: "USD" }); await 合同(a, 100, "USD");
    const b = await 单({ name: "编造订单乙" });
    const d = await 读();
    expect([d.缺汇率单数, d.没填单数]).toEqual([1, 1]);
    expect((await 行(b)).应收).toBeNull();
  });
  it("没签约的不列；销售读到 null；总开关关着读到 null", async () => {
    await 单({ phase: "商机", signDate: null });
    expect((await 读()).客户).toEqual([]);
    expect(await 以(销售, () => 读财务总览(mocks.user as never))).toBeNull();
    await 开(false);
    expect(await 以(财务, () => 读财务总览(mocks.user as never))).toBeNull();
  });
});

const 平台 = (projectId: string, orderAmount: number | null, 补: Record<string, unknown> = {}) => prisma.entProjectFinance.create({ data: { projectId, platformOrder: true, orderAmount, orderCurrency: orderAmount === null ? null : "CNY", ...补 } });
const 建批 = (items: { projectId: string; orderAmount: number }[], currency = "CNY", 补: Record<string, unknown> = {}) => prisma.entPlatformSettle.create({ data: { platform: "编造平台", currency, createdById: 财务.id, items: { create: items }, ...补 } as never });
const 批款 = (settleId: string, amount: number, currency = "CNY") => prisma.entPlatformReceipt.create({ data: { settleId, amount, currency, paidAt: 今, confirmedAt: 今, createdById: 财务.id } as never });
const 页 = async (id: string) => { 忘掉企业版范围(); return 以(财务, () => 付款情况(mocks.user as never, id)); };

describe("返修：和项目页、定稿对得上", () => {
  it("老平台单没进批次：订单金额算进历史未核，不报没填金额；有合同也认订单金额", async () => {
    const a = await 单({ signDate: 前 }); await 平台(a, 10);
    const b = await 单({ signDate: 前 }); await 合同(b, 100, "CNY", 前); await 平台(b, 10);
    const d = await 读();
    expect([三(d.历史未核), d.没填单数]).toEqual([[20, 0, 20], 0]);
    expect((await 行(a)).应收).toEqual([{ 币种: "CNY", 金额: 10 }]);
  });
  it("减款用了别的币种：写算不出、单列几单，不进合计，和项目页一样", async () => {
    const p = await 单(); await 合同(p, 100); await 合同(p, -10, "USD", 今, "补充协议"); await 汇率(p, 7);
    const d = await 读();
    expect((await 页(p))!.提示).toBe(阶段话.减款混币);
    expect([三(d.启用后), d.算不出单数, d.没填单数, d.客户[0].没算进]).toEqual([[0, 0, 0], 1, 0, 1]);
    const x = await 行(p);
    expect([x.算不出, x.应收, x.余额]).toEqual([true, null, []]);
  });
  it("只剩减款：应收按 0，不拉低总数", async () => {
    const a = await 单(); await 合同(a, 100);
    const b = await 单(); await 合同(b, -30, "CNY", 今, "补充协议");
    expect(三((await 读()).启用后)).toEqual([100, 0, 100]);
    expect((await 行(b)).应收).toEqual([{ 币种: "CNY", 金额: 0 }]);
  });
  it("美元批次收齐：原币行仍看得到应收、已收", async () => {
    const p = await 单({ currency: "USD" }); await 平台(p, 20, { orderCurrency: "USD" });
    const 批 = await 建批([{ projectId: p, orderAmount: 20 }], "USD", { settledAt: 今 });
    await 批款(批.id, 20, "USD");
    expect((await 读()).原币).toEqual([{ 币种: "USD", 应收: 20, 已收: 20, 余额: 0 }]);
  });
  it("平台单取消核过：客户行写留下金额，没约定留下写已取消", async () => {
    const a = await 单(); await 平台(a, 20, { cancelStatus: "已核" });
    let d = await 读();
    expect([d.客户[0].平台订单, d.客户[0].平台取消, (await 行(a)).平台!.取消]).toEqual([[], true, { 留下: null }]);
    const b = await 单(); await 平台(b, 30, { cancelStatus: "已核", cancelKeepAmount: 5, cancelKeepCurrency: "CNY" });
    d = await 读();
    expect(d.客户[0].平台订单).toEqual([{ 币种: "CNY", 金额: 5 }]);
    expect((await 行(b)).平台!.取消).toEqual({ 留下: { 币种: "CNY", 金额: 5 } });
    expect(三(d.启用后)).toEqual([5, 0, 0]);
  });
});

describe("对账：200 单，总览、项目页、待办三处应收一样", () => {
  it("固定种子造单，逐单相等、合计等于各单相加", async () => {
    let 种 = 20;
    const 随 = () => { 种 = (种 * 48271) % 2147483647; return 种 / 2147483647; };
    const 数 = (n: number) => 100 + Math.floor(随() * n);
    const 类们 = ["单合同", "补充协议", "减款", "两币", "混币", "只剩减款", "退款", "取消", "结算", "项目格", "没填", "平台单", "平台进批"] as const;
    const 造: { id: string; 类: (typeof 类们)[number]; 老: boolean; 订单: number; 币: string; 留: number | null; 消: boolean }[] = [];
    const 批行: Record<string, { projectId: string; orderAmount: number }[]> = { CNY: [], USD: [] };
    for (let i = 0; i < 200; i++) {
      const 类 = 类们[i % 类们.length], 老 = 随() < 0.4, 时 = 老 ? 前 : 今, a = 数(900);
      const 平 = 类 === "平台单" || 类 === "平台进批", 币 = 平 && 随() < 0.3 ? "USD" : "CNY", 消 = 平 && 随() < 0.3;
      const 留 = 消 && 随() < 0.5 ? 7 : null;
      const id = await 单({ name: `编造订单${i}`, signDate: 时, ...(类 === "结算" ? { settleAmount: a - 5, settleCurrency: "CNY", settleStatus: "已确认" } : {}), ...(类 === "项目格" ? { contractAmount: a } : {}), ...(类 === "取消" ? { result: "异常状态" } : {}) });
      造.push({ id, 类, 老, 订单: a, 币, 留, 消 });
      if (平) {
        await 汇率(id, 7);
        await 平台(id, a, { orderCurrency: 币, ...(消 ? { cancelStatus: "已核", cancelKeepAmount: 留, cancelKeepCurrency: 留 === null ? null : 币 } : {}) });
        if (类 === "平台进批") 批行[币].push({ projectId: id, orderAmount: a });
        continue;
      }
      await 汇率(id, 7);
      if (类 === "没填" || 类 === "项目格") continue;
      if (类 === "只剩减款") { await 合同(id, -30, "CNY", 时, "补充协议"); continue; }
      await 合同(id, a, "CNY", 时);
      if (类 === "补充协议") await 合同(id, 20, "CNY", 今, "补充协议");
      if (类 === "减款") await 合同(id, -20, "CNY", 今, "补充协议");
      if (类 === "两币") await 合同(id, 30, "USD", 时, "补充协议");
      if (类 === "混币") await 合同(id, -3, "USD", 今, "补充协议");
      if (类 === "退款") {
        const 款 = await 到账(id, 90);
        await prisma.entRefund.create({ data: { projectId: id, kind: "多收", paymentId: 款.id, amount: 10, currency: "CNY", status: "已确认", byUserId: 销售.id } });
      } else if (随() < 0.5) await 到账(id, 50);
      if (类 === "取消") await prisma.entProjectFinance.create({ data: { projectId: id, cancelStatus: "已核", cancelKeepAmount: 随() < 0.5 ? 40 : null, cancelKeepCurrency: "CNY" } });
    }
    for (const [币, 行们] of Object.entries(批行)) await 建批(行们, 币);
    const d = await 读();
    const 单of = new Map(d.客户.flatMap((c) => c.单).map((x) => [x.id, x]));
    expect(单of.size).toBe(200);
    忘掉企业版范围();
    const 待办 = await 以(财务, () => 放行摆数们(mocks.user as never, 造.map((x) => x.id)));
    const 非零 = (行们: { 币种: string; 金额: number | null }[]) => Object.fromEntries(行们.filter((r) => r.金额).map((r) => [r.币种, r.金额]));
    const 和: Record<string, number> = {};
    let 人民币 = 0, 混数 = 0;
    const 加 = (币: string, n: number) => { 和[币] = (和[币] ?? 0) + n; };
    for (const x of 造) {
      const 总 = 单of.get(x.id)!, 标 = `${x.类}${x.老 ? "老" : "新"}`;
      if (x.类 === "平台单" || x.类 === "平台进批") {
        const 该 = x.消 ? x.留 ?? 0 : x.订单;
        if (x.消) expect(总.平台!.取消, 标).toEqual({ 留下: x.留 === null ? null : { 币种: x.币, 金额: x.留 } });
        else expect(总.平台!.订单金额, 标).toEqual({ 币种: x.币, 金额: x.订单 });
        if (x.类 === "平台单" && x.老) { expect(非零(总.应收!), 标).toEqual(非零([{ 币种: x.币, 金额: 该 }])); 人民币 += x.币 === "CNY" ? 该 : 该 * 7; 加(x.币, 该); }
        else { 加(x.币, 该); if (x.币 === "CNY") 人民币 += 该; }
        continue;
      }
      const 项 = (await 页(x.id))!;
      const 页应收 = 非零(项.按币.map((r) => ({ 币种: r.币种, 金额: r.合同总额 })));
      expect(非零(待办.get(x.id)!.按币.map((r) => ({ 币种: r.币种, 金额: r.合同总额 }))), 标).toEqual(页应收);
      expect(非零(总.已收), 标).toEqual(非零(项.按币.map((r) => ({ 币种: r.币种, 金额: r.已收 }))));
      expect(总.算不出, 标).toBe(项.提示 === 阶段话.减款混币);
      if (总.算不出) { 混数++; expect(总.应收, 标).toBeNull(); continue; }
      if (总.应收 === null) { expect(页应收, 标).toEqual({}); continue; }
      expect(非零(总.应收 as 额[]), 标).toEqual(页应收);
      for (const r of 总.应收) { 加(r.币种, r.金额); 人民币 += r.币种 === "CNY" ? r.金额 : r.金额 * 7; }
    }
    expect([d.算不出单数, d.缺汇率单数]).toEqual([混数, 0]);
    expect(混数).toBeGreaterThan(0);
    expect(d.启用后.应收 + d.历史未核.应收).toBe(人民币);
    const 原 = d.原币.find((r) => r.币种 === "USD")!;
    expect(原.应收).toBe(和.USD);
  }, 90_000);
});

describe("销售订单号", () => {
  const 现 = async (p: string) => (await prisma.entProjectFinance.findUnique({ where: { projectId: p } }))?.salesOrderNo ?? null;
  it("财务和负责人能填，别人不行；最长 50；看到的旧值对不上就拒；空 = 清掉；关着不写", async () => {
    const p = await 单(); 忘掉企业版范围();
    expect(await 以(别人, () => 存销售订单号Action(p, "SO-1", ""))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 存销售订单号Action(p, "SO-1", ""))).toEqual({ ok: true });
    expect(await 以(财务, () => 存销售订单号Action(p, "SO-2", ""))).toMatchObject({ ok: false, error: expect.stringContaining("刷新") });
    expect(await 以(财务, () => 存销售订单号Action(p, "x".repeat(51), "SO-1"))).toMatchObject({ ok: false });
    expect(await 现(p)).toBe("SO-1");
    expect(await 以(财务, () => 存销售订单号Action(p, " SO-2 ", "SO-1"))).toEqual({ ok: true });
    expect((await 行(p)).订单号).toBe("SO-2");
    expect(await 以(财务, () => 存销售订单号Action(p, "", "SO-2"))).toEqual({ ok: true });
    expect(await 现(p)).toBeNull();
    await 开(false);
    expect(await 以(销售, () => 存销售订单号Action(p, "SO-3", ""))).toMatchObject({ ok: false });
  });
});
