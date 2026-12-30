/**
 * 付款阶段（T-1056 第二趟）：存、合计等于应收、调平、到账冲抵、事件算应收日、款齐、开关关着照旧。
 * 测试数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日, 北京时刻 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认回款, 撤销回款确认 } from "@/packs/finance/lib/proof-db";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 能力表 } from "@/lib/capability";
import { 发起变更, 审变更, 传签好件 } from "@/packs/finance/lib/board/contract-change-db";
import { 写一步 } from "@/packs/finance/lib/recon-steps";
import { 存签约日期 } from "@/lib/project/sign-date-db";
import { 存付款阶段, 改冲抵, 记阶段事件, 调平付款阶段, 重冲付款阶段, 算应收日, 阶段话, 两份欠款, 老单吗, type 阶段输入 } from "@/packs/finance/lib/board/stage-db";
import { 付款情况, 转抵多收, 退多收 } from "@/packs/finance/lib/board/stage-view-db";
import { 撤销退款确认, 退款话 } from "@/packs/finance/lib/board/refund-db";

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

const 三段: 阶段输入[] = [
  { name: "预付", percent: 30, triggerEvent: "签约", beforeShip: true },
  { name: "发货款", percent: 60, triggerEvent: "发货", days: 3, dayKind: "自然日", beforeShip: true },
  { name: "质保金", percent: 10, triggerEvent: "验收", days: 365, dayKind: "自然日", retention: true },
];
/** 相对 T0 第 n 天（北京日历）；T0 当天是周一，日(4) 是周五 */
const 日 = (n: number) => 北京日(new Date(T0 + n * 天));
const 存 = (行: 阶段输入[], u: 人 = 销售, 原因?: string) => 以(u, () => 存付款阶段(u, 项目id, 行, { 原因, 现在: new Date(T0) }));
const 段们 = () => prisma.entPaymentStage.findMany({ where: { projectId: 项目id, voidedAt: null }, orderBy: { sort: "asc" } });
const 金额 = async () => (await 段们()).map((s) => s.amount);
const 到账 = async (amount: number, i = 0) => (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0 + i * 天), currency: "CNY", amount, userId: 销售.id } })).id;
const 确认 = async (id: string) => expect(await 以(财务, () => 确认回款(财务, id, new Date(T0), "cash"))).toMatchObject({ ok: true });
const 冲 = async () => {
  const [们, 行] = [await 段们(), await prisma.entPaymentAlloc.findMany({ where: { projectId: 项目id } })];
  return 们.map((s) => 行.filter((a) => a.stageId === s.id).reduce((n, a) => n + a.amount, 0));
};

describe("存付款阶段", () => {
  it("负责人和财务能建改；别人和直接带编号调都拒", async () => {
    expect(await 存(三段)).toEqual({ ok: true });
    expect(await 金额()).toEqual([300, 600, 100]);
    expect(await 存((await 段们()).map((s) => ({ id: s.id, name: s.name, amount: s.amount, triggerEvent: s.triggerEvent, days: s.days, dayKind: s.dayKind })), 财务)).toEqual({ ok: true });
    expect(await 存(三段, 别人)).toMatchObject({ ok: false });
    expect(await 以(别人, () => 付款情况(别人, 项目id))).toBeNull();
  });
  it("合计不等于应收不让存，写差多少", async () => {
    expect(await 存([{ name: "一", amount: 800 }])).toEqual({ ok: false, error: "各段合计 800 CNY，应收 1,000 CNY，还差 200 CNY" });
    expect(await 存([{ name: "一", amount: 1200 }])).toMatchObject({ error: expect.stringContaining("多了 200 CNY") });
    expect(await 段们()).toHaveLength(0);
  });
  it("签订合同没完成随便改日期；完成后改日期要写原因，带原因和日志", async () => {
    await 存([{ name: "一", amount: 1000, dueDate: 日(100) }]);
    const id = (await 段们())[0].id;
    expect(await 存([{ id, name: "一", amount: 1000, dueDate: 日(130) }])).toEqual({ ok: true });
    await prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
    expect(await 存([{ id, name: "一", amount: 1000, dueDate: 日(160) }])).toEqual({ ok: false, error: 阶段话.要原因 });
    expect(await 存([{ id, name: "一", amount: 1000, dueDate: 日(160) }], 销售, "客户延期")).toEqual({ ok: true });
    expect((await 段们())[0]).toMatchObject({ delayReason: "客户延期", delayedFrom: 北京时刻(日(130)) });
    expect(await prisma.auditLog.count({ where: { action: "payment-stage-save", summary: { contains: "客户延期" } } })).toBe(1);
  });
});

describe("应收变了自动调平", () => {
  const 改应收 = async (n: number) => { await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: n } }); await 以(销售, () => 调平付款阶段(销售, 项目id)); };
  it("变少从最后一段往前减；变多加在没收清的段上", async () => {
    await 存(三段);
    await 改应收(850);
    expect(await 金额()).toEqual([300, 550, 0]);
    await 改应收(1100);
    expect(await 金额()).toEqual([300, 600, 200]); // 先恢复到录的数，超出的 100 才算新加
  });
  it("减下去再加回来，恢复到录的数，不累减", async () => {
    await 存([{ name: "首", amount: 300 }, { name: "尾", amount: 700 }]);
    await 改应收(800);
    await 改应收(700);
    expect(await 金额()).toEqual([300, 400]);
    await 存((await 段们()).map((s) => ({ id: s.id, name: "改名" + s.name, amount: s.amount }))); // 金额没动，录的数还在
    await 改应收(1000);
    expect(await 金额()).toEqual([300, 700]);
  });
  it("旧行没记录的数：按现值当底", async () => {
    await 存([{ name: "首", amount: 300 }, { name: "尾", amount: 700 }]);
    await prisma.entPaymentStage.updateMany({ where: { projectId: 项目id }, data: { baseAmount: null } });
    await 改应收(200);
    await 改应收(1000);
    expect(await 金额()).toEqual([300, 700]);
  });
  it("都收清了变多 = 加一段追加款", async () => {
    await 存(三段);
    await 确认(await 到账(1000));
    await 改应收(1200);
    expect(await 金额()).toEqual([300, 600, 100, 200]);
    expect((await 段们())[3].name).toBe("追加款");
  });
});

describe("到账冲抵", () => {
  beforeEach(async () => { await 存(三段); });
  it("先冲最早没结清的段，一笔拆几段；撤销确认跟着退回", async () => {
    const a = await 到账(500), b = await 到账(450, 1);
    await 确认(a); await 确认(b);
    expect(await 冲()).toEqual([300, 600, 50]);
    expect(await 以(管, () => 撤销回款确认(管, a, "录错了", new Date(T0)))).toMatchObject({ ok: true });
    expect(await 冲()).toEqual([300, 150, 0]);
  });
  it("同一笔重复确认、同时确认，只冲一次", async () => {
    const a = await 到账(500);
    await Promise.all([确认(a), 确认(a)]);
    await 确认(a);
    await Promise.all([以(财务, () => 重冲付款阶段(财务, 项目id)), 以(财务, () => 重冲付款阶段(财务, 项目id))]);
    expect(await 冲()).toEqual([300, 200, 0]);
    expect(await prisma.entPaymentAlloc.count({ where: { paymentId: a } })).toBe(2);
  });
  it("退款先冲预收，不把结清的段打回欠款", async () => {
    const a = await 到账(1100);
    await 确认(a);
    await prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId: a, amount: 100, currency: "CNY", status: "已确认", byUserId: 财务.id } });
    await 以(财务, () => 重冲付款阶段(财务, 项目id));
    expect(await 冲()).toEqual([300, 600, 100]);
  });
  it("财务能改冲哪段，之后自动重算不动它；别人直接调拒", async () => {
    const a = await 到账(100);
    await 确认(a);
    const 末 = (await 段们())[2].id;
    expect(await 以(销售, () => 改冲抵(销售, a, [{ stageId: 末, amount: 100 }]))).toEqual({ ok: false, error: 阶段话.只财务冲 });
    expect(await 以(财务, () => 改冲抵(财务, a, [{ stageId: 末, amount: 200 }]))).toEqual({ ok: false, error: 阶段话.冲多了 });
    expect(await 以(财务, () => 改冲抵(财务, a, [{ stageId: 末, amount: 100 }]))).toEqual({ ok: true });
    await 确认(await 到账(300, 1));
    expect(await 冲()).toEqual([300, 0, 100]);
  });
  it("款齐只看发货前要收的；没有付款阶段不自动判", async () => {
    await 确认(await 到账(800));
    expect((await 以(财务, () => 付款情况(财务, 项目id)))!.按币[0].发货前).toEqual({ 应收: 900, 已收: 800, 还差: 100, 款齐: false });
    await prisma.entPaymentStage.updateMany({ where: { projectId: 项目id }, data: { voidedAt: new Date(T0) } });
    expect((await 以(财务, () => 付款情况(财务, 项目id)))!.按币[0]).toMatchObject({ 合同总额: 1000, 已收: 800, 发货前: null });
  });
});

describe("事件算应收日", () => {
  it("自然日按自然日、工作日跳过周末；事件发生时写上", async () => {
    const 周五 = 北京时刻(`${日(4)} 10:00`);
    expect(算应收日(周五, 1, "自然日")).toEqual(北京时刻(日(5)));
    expect(算应收日(周五, 1, "工作日")).toEqual(北京时刻(日(7)));
    await 存(三段);
    expect((await 段们())[1].dueAt).toBeNull();
    await 以(销售, () => 记阶段事件(销售, 项目id, "发货", 周五));
    expect((await 段们())[1]).toMatchObject({ eventAt: 周五, dueAt: 北京时刻(日(7)) });
  });
});

const 变老单 = () => prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } });
/** 开通后生效过一次补充协议 = 启用后有 200 */
const 加补充 = async () => {
  await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", newAmount: 200, newCurrency: "CNY", reason: "客户加量", byUserId: 销售.id } });
  await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1200 } });
};

describe("老单只对启用后那一份校验", () => {
  beforeEach(async () => { await 变老单(); });
  it("没有启用后部分：可以不填，填了也不拦合计", async () => {
    expect(await 存([])).toEqual({ ok: true });
    expect(await 存([{ name: "原来的尾款", amount: 300 }])).toEqual({ ok: true });
    expect(await 金额()).toEqual([300]);
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect(await 金额()).toEqual([300]);
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 250 } });
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect(await 金额()).toEqual([250]);
  });
  it("有启用后部分：合计、比例、调平都按这一份", async () => {
    await 加补充();
    expect(await 存([{ name: "整单", amount: 1200 }])).toMatchObject({ error: expect.stringContaining("应收 200 CNY") });
    expect(await 存([])).toMatchObject({ ok: false });
    expect(await 存([{ name: "首", percent: 50 }, { name: "尾", percent: 50 }])).toEqual({ ok: true });
    expect(await 金额()).toEqual([100, 100]);
    await 加补充(); // 再加 200
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect(await 金额()).toEqual([100, 300]);
  });
});

const 记款 = async (amount: number, part: string | null, i = 0) => {
  const id = await 到账(amount, i);
  if (part) await prisma.entProjectPayment.update({ where: { id }, data: { part } });
  await 确认(id);
  return id;
};
const 加量段 = [{ name: "加量款", amount: 200, beforeShip: true }];
const 发货前 = async () => (await 以(财务, () => 付款情况(财务, 项目id)))!.按币[0];

describe("老单原来的到账不冲启用后新加的段", () => {
  beforeEach(async () => { await 变老单(); await 加补充(); expect(await 存(加量段)).toEqual({ ok: true }); });

  it("标原来的、没选归哪份的都冲 0；手改也拒", async () => {
    const id = await 记款(1000, "原来的");
    await 记款(100, null, 1);
    expect(await 冲()).toEqual([0]);
    expect(await 发货前()).toMatchObject({ 已收: 1100, 发货前: { 还差: 200, 款齐: false } });
    const [段] = await 段们();
    expect(await 以(财务, () => 改冲抵(财务, id, [{ stageId: 段.id, amount: 200 }]))).toEqual({ ok: false, error: 阶段话.原来的钱 });
  });
  it("标新加的冲进去；混着只算新加的；撤回确认、退款退回", async () => {
    await 记款(1000, "原来的");
    const 新 = await 记款(200, "新加的", 1);
    expect(await 冲()).toEqual([200]);
    expect((await 发货前()).发货前).toMatchObject({ 还差: 0, 款齐: true });
    await prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId: 新, amount: 50, currency: "CNY", reason: "编造退款", status: "已确认", byUserId: 销售.id } });
    await 以(财务, () => 重冲付款阶段(财务, 项目id));
    expect(await 冲()).toEqual([150]);
    // 名下有已确认退款的回款不许撤销确认（T-1074）：先撤退款确认，再撤回款确认
    expect(await 以(管, () => 撤销回款确认(管, 新, "录错了", new Date(T0)))).toEqual({ ok: false, error: 退款话.已退过 });
    expect(await 冲()).toEqual([150]);
    const 单 = await prisma.entRefund.findFirstOrThrow({ where: { paymentId: 新 } });
    expect(await 以(管, () => 撤销退款确认(管, 单.id, "记错了", new Date(T0)))).toMatchObject({ ok: true });
    expect(await 以(管, () => 撤销回款确认(管, 新, "录错了", new Date(T0)))).toMatchObject({ ok: true });
    expect(await 冲()).toEqual([0]);
  });
  it("应收和阶段里都没有的币种收了钱、没有到账汇率：不整笔列多收，提示缺到账日汇率", async () => {
    const id = (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "USD", amount: 172.62, part: "新加的", userId: 销售.id } })).id;
    await 确认(id);
    const 情 = (await 以(财务, () => 付款情况(财务, 项目id)))!;
    expect(情.按币.find((b) => b.币种 === "USD")).toMatchObject({ 合同总额: null, 已收: 172.62, 发货前: null, 多收: null });
    expect(情.提示).toBe(阶段话.缺到账汇率("USD"));
    expect(await 以(财务, () => 退多收(财务, 项目id, "USD", new Date(T0)))).toEqual({ ok: false, error: 阶段话.没多收 });
  });
  it("调平找没收清的段也不认原来的钱：加在原段上，不另起追加款", async () => {
    await 记款(1000, "原来的");
    await 加补充();
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect(await 金额()).toEqual([400]);
  });
  it("多份合同：应收按几份合同合计，原来的钱照样不冲新段", async () => {
    await 写能力开关(能力表.多合同, true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    for (const [kind, amount] of [["主合同", 1000], ["补充协议", 200]] as const) await prisma.entProjectContract.create({ data: { projectId: 项目id, kind, amount, currency: "CNY" } });
    await 记款(1000, "原来的");
    await 以(财务, () => 重冲付款阶段(财务, 项目id));
    expect(await 冲()).toEqual([0]);
  });
});

describe("老单：原来的段和新加的段各调各的", () => {
  const 调 = () => 以(销售, () => 调平付款阶段(销售, 项目id));
  const 变更 = (oldAmount: number | null, newAmount: number | null, newCurrency = "CNY") => prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", oldAmount, ...(oldAmount == null ? {} : { oldCurrency: "CNY" }), newAmount, newCurrency, reason: "编造原因", byUserId: 销售.id } });
  const 补录 = async () => {
    expect(await 存([{ name: "原首款", amount: 300, beforeShip: true }, { name: "原尾款", amount: 700 }])).toEqual({ ok: true });
    await 确认(await 到账(300));
    expect(await 冲()).toEqual([300, 0]);
  };
  const 作废补充 = async () => {
    await prisma.entContractChange.updateMany({ where: { projectId: 项目id }, data: { status: "作废" } });
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1000 } }); await 调();
  };
  beforeEach(async () => { await 变老单(); });

  it("补录过历史阶段再加钱：原来的一分不动，新加的另起一段", async () => {
    await 补录(); await 加补充(); await 调();
    expect(await 金额()).toEqual([300, 700, 200]);
    expect(await 冲()).toEqual([300, 0, 0]);
    expect((await 发货前()).已收).toBe(300);
  });
  it("没补录：调平什么都不写，之后存的段就是新加的那一份", async () => {
    await 确认(await 到账(1000));
    await 加补充(); await 调();
    expect(await 金额()).toEqual([]);
    expect(await 存([{ name: "原款", amount: 1000 }, ...加量段])).toMatchObject({ error: expect.stringContaining(阶段话.原来不能补录) });
    expect(await 存(加量段)).toEqual({ ok: true });
    expect(await 冲()).toEqual([0]);
  });
  it("加两次、再减额、再作废补充协议：只动新加的段", async () => {
    await 补录(); await 加补充(); await 调();
    await 加补充(); await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1400 } }); await 调();
    expect(await 金额()).toEqual([300, 700, 400]);
    await 记款(150, "新加的", 1);
    expect(await 冲()).toEqual([300, 0, 150]);
    await 变更(300, 0); await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1100 } }); await 调();
    expect(await 金额()).toEqual([300, 700, 100]);
    expect(await 冲()).toEqual([300, 0, 100]);
    await prisma.entContractChange.updateMany({ where: { projectId: 项目id }, data: { status: "作废" } });
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1000 } }); await 调();
    expect(await 金额()).toEqual([300, 700, 0]);
    expect(await 冲()).toEqual([300, 0, 0]);
  });
  it("作废补充协议、净增加回到 0：新加的钱还是不冲原来的段，列为多收", async () => {
    expect(await 存([{ name: "首款", amount: 300, beforeShip: true }, { name: "尾款", amount: 700 }])).toEqual({ ok: true });
    await 加补充(); await 调();
    await 记款(200, "新加的");
    await 记款(100, "原来的", 1);
    await 作废补充();
    expect(await 金额()).toEqual([300, 700, 0]);
    expect(await 冲()).toEqual([100, 0, 0]);
    expect((await 发货前()).发货前).toMatchObject({ 应收: 300, 已收: 100, 还差: 200, 款齐: false });
  });
  it("整单减到比原来还少：原来的从最后一段往下减", async () => {
    await 补录();
    await 变更(1000, 800); await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 800 } }); await 调();
    expect(await 金额()).toEqual([300, 500]);
  });
  it("老单 1000→800→1000 回到原样", async () => {
    await 补录();
    await 变更(1000, 800); await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 800 } }); await 调();
    expect(await 金额()).toEqual([300, 500]);
    await 变更(800, 1000); await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1000 } }); await 调();
    expect(await 金额()).toEqual([300, 700]);
  });
  it("结算确认 900 再撤销，回到原样", async () => {
    await 写能力开关(能力表.财务管理, true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    await 补录();
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "已确认", settleAmount: 900, settleCurrency: "CNY" } }); await 调();
    expect(await 金额()).toEqual([300, 600]);
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: null, settleAmount: null } }); await 调();
    expect(await 金额()).toEqual([300, 700]);
  });
  it("手改也分份：新加的钱冲不了原来的段", async () => {
    await 补录(); await 加补充(); await 调();
    const id = await 记款(200, "新加的", 1);
    const [首, , 新] = await 段们();
    expect(await 以(财务, () => 改冲抵(财务, id, [{ stageId: 首.id, amount: 100 }]))).toEqual({ ok: false, error: 阶段话.新加的钱 });
    expect(await 以(财务, () => 改冲抵(财务, id, [{ stageId: 新.id, amount: 100 }]))).toEqual({ ok: true });
    expect(await 冲()).toEqual([300, 0, 100]);
  });
  it("多币种：补充协议是美元，人民币的原段不动", async () => {
    await 写能力开关(能力表.多合同, true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 1000, currency: "CNY" } });
    await 补录();
    await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "补充协议", amount: 50, currency: "USD" } });
    await 变更(null, 50, "USD"); await 调();
    expect((await 段们()).map((s) => [s.amount, s.currency])).toEqual([[300, "CNY"], [700, "CNY"], [50, "USD"]]);
    expect(await 冲()).toEqual([300, 0, 0]);
  });
});

describe("多收：财务选转抵原来的还是退", () => {
  let 新款 = "";
  const 转 = (u: 人 = 财务) => 以(u, () => 转抵多收(u, 项目id, "CNY", new Date(T0)));
  const 退 = (u: 人 = 财务) => 以(u, () => 退多收(u, 项目id, "CNY", new Date(T0)));
  const 看 = async () => (await 发货前()).多收;
  const 款 = () => prisma.entProjectPayment.findUniqueOrThrow({ where: { id: 新款 } });
  beforeEach(async () => {
    await 变老单();
    expect(await 存([{ name: "首款", amount: 300, beforeShip: true }, { name: "尾款", amount: 700 }])).toEqual({ ok: true });
    await 加补充(); await 以(销售, () => 调平付款阶段(销售, 项目id));
    新款 = await 记款(200, "新加的");
    await 记款(100, "原来的", 1);
    await prisma.entContractChange.updateMany({ where: { projectId: 项目id }, data: { status: "作废" } });
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 1000 } });
    await 以(销售, () => 调平付款阶段(销售, 项目id));
  });

  it("没选之前只列出来，不动钱", async () => {
    expect(await 看()).toEqual({ 金额: 200, 话: 阶段话.多收 });
    expect((await 款()).offsetAmount).toBeNull();
    expect(await prisma.entRefund.count()).toBe(0);
  });
  it("只有财务和系统管理员能选；负责人、别人直接调拒", async () => {
    for (const u of [销售, 别人]) {
      expect(await 转(u)).toEqual({ ok: false, error: 阶段话.只财务选 });
      expect(await 退(u)).toEqual({ ok: false, error: 阶段话.只财务选 });
    }
    expect((await 款()).offsetAmount).toBeNull();
    expect(await prisma.entRefund.count()).toBe(0);
    expect(await 转(管)).toEqual({ ok: true });
  });
  it("转抵：回款原行不改，记转抵数，冲到首款，写日志；再点一次拒", async () => {
    const 前 = await 款();
    expect(await 转()).toEqual({ ok: true });
    const 后 = await 款();
    expect(后).toEqual({ ...前, offsetAmount: 200 });
    expect(await 冲()).toEqual([300, 0, 0]);
    expect(await 发货前()).toMatchObject({ 已收: 300, 多收: null, 发货前: { 还差: 0, 款齐: true } });
    expect(await 以(销售, async () => 两份欠款(prisma as never, 项目id, await 老单吗(项目id)))).toBeNull();
    expect(await prisma.auditLog.count({ where: { entityId: 项目id, action: "payment-surplus" } })).toBe(1);
    expect(await 转()).toEqual({ ok: false, error: 阶段话.没多收 });
    expect(await 退()).toEqual({ ok: false, error: 阶段话.没多收 });
  });
  it("撤销确认时转抵一起清，再确认回到多收待处理", async () => {
    await 转();
    expect(await 以(管, () => 撤销回款确认(管, 新款, "录错了", new Date(T0)))).toMatchObject({ ok: true });
    expect((await 款()).offsetAmount).toBeNull();
    expect(await 冲()).toEqual([100, 0, 0]);
    await 确认(新款);
    expect(await 冲()).toEqual([100, 0, 0]);
    expect(await 看()).toMatchObject({ 金额: 200 });
  });
  it("两人同时点转抵只成一次", async () => {
    const 果 = await Promise.all([转(), 转()]);
    expect(果.filter((r) => r.ok)).toHaveLength(1);
    expect((await 款()).offsetAmount).toBe(200);
    expect(await prisma.auditLog.count({ where: { entityId: 项目id, action: "payment-surplus" } })).toBe(1);
  });
  it("退：只建一张待确认退款单，不自动确认、不动钱；之后不能再退或转", async () => {
    const 果 = await Promise.all([退(), 退()]);
    expect(果.filter((r) => r.ok)).toHaveLength(1);
    expect(await prisma.entRefund.findMany()).toMatchObject([{ paymentId: 新款, amount: 200, currency: "CNY", kind: "退多付", status: "待确认", byUserId: 财务.id, confirmedAt: null }]);
    expect(await 看()).toBeNull();
    expect(await 冲()).toEqual([100, 0, 0]);
    expect(await 转()).toEqual({ ok: false, error: 阶段话.没多收 });
  });
  it("原来的只欠一部分：转抵到欠数为止，剩下的还是多收，只能退", async () => {
    await 记款(800, "原来的", 2);
    expect(await 转()).toEqual({ ok: true });
    expect((await 款()).offsetAmount).toBe(100);
    expect(await 看()).toMatchObject({ 金额: 100 });
    expect(await 转()).toEqual({ ok: false, error: 阶段话.原来收清了 });
    expect(await 退()).toEqual({ ok: true });
    expect(await prisma.entRefund.findMany()).toMatchObject([{ amount: 100, status: "待确认" }]);
  });
  it("总开关关着：两个动作都拒，什么都不写", async () => {
    await 开(undefined);
    expect(await 转()).toEqual({ ok: false, error: 阶段话.关着 });
    expect(await 退()).toEqual({ ok: false, error: 阶段话.关着 });
    expect((await 款()).offsetAmount).toBeNull();
    expect(await prisma.entRefund.count()).toBe(0);
  });
});

describe("跨币种结算的老单按赢单汇率折", () => {
  const 结算 = () => prisma.project.update({ where: { id: 项目id }, data: { settleStatus: "已确认", settleAmount: 122, settleCurrency: "CNY" } });
  beforeEach(async () => {
    for (const k of [能力表.多合同, 能力表.财务管理]) await 写能力开关(k, true);
    invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    await 变老单();
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 80 } });
    for (const [kind, amount, currency] of [["主合同", 80, "CNY"], ["补充协议", 6, "USD"]] as const) await prisma.entProjectContract.create({ data: { projectId: 项目id, kind, amount, currency } });
    await prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", status: "已生效", newAmount: 6, newCurrency: "USD", reason: "客户加量", byUserId: 销售.id } });
    expect(await 存([{ name: "加量款", amount: 6, currency: "USD" }])).toEqual({ ok: true });
    await 结算();
  });
  it("有赢单汇率：美元段归 0，折成人民币放进新加的段；撤销结算恢复", async () => {
    await prisma.entProjectFx.create({ data: { projectId: 项目id, currency: "USD", rate: 7, day: 日(0) } });
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect((await 段们()).map((s) => [s.amount, s.currency, s.part])).toEqual([[0, "USD", "新加的"], [42, "CNY", "新加的"]]);
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: null, settleAmount: null } });
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect((await 段们()).map((s) => [s.amount, s.currency])).toEqual([[6, "USD"]]); // 结算开的那段一起撤掉
  });
  it("美元段收过钱再结算成人民币：美元还在账上，不当多收、不能退；撤销结算恢复", async () => {
    await prisma.entProjectFx.create({ data: { projectId: 项目id, currency: "USD", rate: 7, day: 日(0) } });
    const id = (await prisma.entProjectPayment.create({ data: { projectId: 项目id, paidAt: new Date(T0), currency: "USD", amount: 6, fxRate: 7, part: "新加的", userId: 销售.id } })).id;
    await 确认(id);
    const 币 = async (c: string) => (await 以(财务, () => 付款情况(财务, 项目id)))!.按币.find((b) => b.币种 === c);
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect(await 币("USD")).toMatchObject({ 合同总额: null, 已收: 6, 多收: null });
    expect(await 币("CNY")).toMatchObject({ 合同总额: 122, 多收: null });
    expect(await 以(财务, () => 退多收(财务, 项目id, "USD", new Date(T0)))).toEqual({ ok: false, error: 阶段话.没多收 });
    expect(await prisma.entRefund.count()).toBe(0);
    await prisma.project.update({ where: { id: 项目id }, data: { settleStatus: null, settleAmount: null } });
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect(await 币("USD")).toMatchObject({ 合同总额: 6, 已收: 6, 多收: null });
    expect(Object.values((await 币("USD"))!.各段已冲)).toEqual([6]);
  });
  it("缺赢单汇率：不猜、各段不动，存和读都给提示", async () => {
    await 以(销售, () => 调平付款阶段(销售, 项目id));
    expect(await 金额()).toEqual([6]);
    expect(await 存([{ name: "加量款", amount: 6, currency: "USD" }])).toEqual({ ok: false, error: 阶段话.缺汇率("USD") });
    expect((await 以(财务, () => 付款情况(财务, 项目id)))!.提示).toBe(阶段话.缺汇率("USD"));
  });
});

describe("动作接上", () => {
  it("改合同签好件生效后，各段跟着调", async () => {
    await 写能力开关(能力表.多合同, true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    const c = await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 1000, currency: "CNY" } });
    await 变老单();
    expect(await 存([{ name: "原来的尾款", amount: 300 }])).toEqual({ ok: true });
    const r = await 以(销售, () => 发起变更(销售, 项目id, { kind: "改金额", contractId: c.id, amount: 250, currency: "CNY", reason: "客户减量" })) as { ok: true; id: string };
    expect(r).toMatchObject({ ok: true });
    await 以(财务, () => 审变更(财务, r.id, { 同意: true, 看到的: "待审" }));
    expect(await 以(销售, () => 传签好件(销售, r.id, { amount: 250, currency: "CNY", 文件: { name: "signed.pdf", mime: "application/pdf", 字节: new Uint8Array([1]) } }))).toMatchObject({ ok: true, status: "已生效" });
    expect(await 金额()).toEqual([250]);
  });
  it("对账导入改合同金额后，各段跟着调", async () => {
    // 合同金额那格空着、阶段按订单确认金额填的单；导入补上金额（已有金额的单签完合同后改不了，走发起变更）
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: null } });
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, orderAmount: 1000, orderCurrency: "CNY", orderConfirmAt: new Date(T0) } });
    expect(await 存(三段)).toEqual({ ok: true });
    await 变老单();
    expect(await 以(管, () => 写一步(管, { 类: "项目钱", 行编号: 项目id, 值: { contractAmount: 850 } } as never, "编造依据"))).toMatchObject({ ok: true });
    expect(await 金额()).toEqual([300, 550, 0]);
  });
  it("改签约日期后，签约那段有应收日", async () => {
    await 存(三段);
    expect(await 以(销售, () => 存签约日期(销售, 项目id, 日(-30), new Date(T0)))).toMatchObject({ ok: true });
    expect((await 段们())[0].eventAt).not.toBeNull();
    expect((await 段们())[0].dueAt).not.toBeNull();
  });
});

describe("总开关关着", () => {
  it("一次不查、什么都不写", async () => {
    await 存(三段);
    await 开(undefined);
    await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 500 } });
    await 调平付款阶段(销售, 项目id); await 重冲付款阶段(财务, 项目id); await 记阶段事件(销售, 项目id, "发货", new Date(T0));
    expect(await 付款情况(财务, 项目id)).toBeNull();
    expect(await 金额()).toEqual([300, 600, 100]);
    expect((await 段们())[1].eventAt).toBeNull();
    expect(await 存(三段)).toEqual({ ok: false, error: 阶段话.关着 });
    await 确认(await 到账(500));
    expect(await prisma.entPaymentAlloc.count()).toBe(0);
  });
});
