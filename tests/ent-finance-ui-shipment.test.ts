/**
 * T-1056 项目页发货卡、财务放行：各角色读出的按钮标志；动作带页面那一版、判不了款齐的确认、直接调动作照拦。总开关关着照旧。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 看全部 } from "@/lib/team-scope";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 读发货卡 } from "@/packs/finance/lib/board/shipment-card";
import * as 动 from "@/packs/finance/ui/projects/id/finance/shipment-actions";
import type { SessionUser } from "@/lib/auth";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 财务: 人, 生产: 人, 项目id: string, 客户id: string;
const T0 = new Date(1_900_000_000_000);

const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 开 = async (板块: boolean) => { for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true); await 写能力开关("finance-board", 板块); 刷(); await 载入能力开关(); };

const 读 = (u: 人) => 以(u, () => 读发货卡(u as unknown as SessionUser, 项目id));
const 能的 = async (u: 人) => Object.entries((await 读(u))?.能 ?? {}).filter(([, v]) => v).map(([k]) => k).sort();
const 表单 = () => ({ expectedDay: 北京日(T0), method: "叫车", address: "编造地址", receiverName: "收货甲", receiverPhone: "13800000009", content: "设备一套" });
const 当前 = async () => { const d = (await 读(财务))!; return d.单们.find((x) => x.id === d.当前)!; };
const 到待放行 = async () => {
  const r = await 以(销售, () => 动.需要发货动作(项目id, 表单()));
  if (!r.ok) throw new Error(r.error);
  const 版 = (await 读(财务))!.单们[0].版本;
  expect(await 以(生产, () => 动.货已备好动作(r.id, 版))).toMatchObject({ ok: true });
  return r.id;
};
const 合同 = (createdAt: Date) => prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 10000, currency: "CNY", createdAt } as never });
const 段 = async (金额: number, 收: number, currency = "CNY") => {
  await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 1, name: "发货前款", amount: 金额, currency, triggerEvent: "签约", beforeShip: true, source: "手填" } });
  if (收) await prisma.entProjectPayment.create({ data: { projectId: 项目id, amount: 收, currency: "CNY", paidAt: T0, confirmedAt: T0, confirmedById: 财务.id, userId: 财务.id } });
};

beforeEach(async () => {
  await resetDb(); 刷(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  生产 = await 造人("p1", "测试生产甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, { 生产: [生产.id] });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY" } })).id;
});

describe("发货卡读出的按钮", () => {
  it("进生产备货：负责人能提；别的销售看不到卡；财务没单子时不画", async () => {
    await 开(true);
    await 记启用时间(new Date(1000));
    // 打开以后才进订单阶段、签约的单，不是开通前的老单
    await 合同(T0);
    await prisma.projectNodeLog.create({ data: { projectId: 项目id, userId: 销售.id, at: T0, fromPhase: "商机", fromNode: "方案敲定", toPhase: "订单", toNode: "合同签订" } });
    expect(await 能的(销售)).toEqual(["存货", "提"]);
    expect(await 读(别的销售)).toBeNull();
    expect(await 读(财务)).toBeNull();
  });
  it("还没进生产备货：没有卡", async () => {
    await 开(true);
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { node: "合同签订" } }));
    expect(await 读(销售)).toBeNull();
  });
  it("待放行：负责人能改撤回取消请代办；财务能放行、有摆数和追款人；生产什么都不能", async () => {
    await 开(true); await 到待放行();
    expect(await 能的(销售)).toEqual(["取消", "撤回", "改", "请代办"].sort());
    expect((await 读(销售))!.摆数).toBeNull();
    const d = (await 读(财务))!;
    expect(await 能的(财务)).toEqual(["放行"]);
    expect(d.摆数).not.toBeNull();
    expect(d.默认追款人).toBe(销售.id);
    expect(d.追款人们.map((u) => u.id)).toContain(销售.id);
    expect(Object.values((await 读(生产))?.能 ?? {}).some(Boolean)).toBe(false);
  });
  it("开通前的老单：负责人能标；标完财务能退回", async () => {
    await 开(true);
    await 记启用时间(T0);
    await 合同(new Date(1_000_000_000_000));
    expect(await 能的(销售)).toEqual(["存货", "提", "标开通前"].sort());
    expect(await 以(销售, () => 动.开通前已发货动作(项目id))).toMatchObject({ ok: true });
    expect((await 读(财务))!.开通前).not.toBeNull();
    expect(await 能的(财务)).toEqual(["退回"]);
  });
});

describe("放行后的按钮（T-1429）", () => {
  it.each(["已放行", "已安排"])("%s：只有财务有「撤回放行」，负责人能改", async (status) => {
    await 开(true);
    await 记启用时间(new Date(1000));
    const id = await 到待放行();
    await 看全部(() => prisma.entShipment.update({ where: { id }, data: { status } }));
    expect(await 能的(财务)).toContain("财务撤回");
    expect(await 能的(销售)).toContain("改");
    expect(await 能的(销售)).not.toContain("财务撤回");
    for (const u of [生产, 别的销售]) expect((await 读(u))?.能.财务撤回 ?? false).toBe(false);
  });
});

describe("财务退回开通前已发货：原因两边都看得到", () => {
  const 回到备货 = () => 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { phase: "订单", node: "生产备货" } }));
  const 标 = () => 以(销售, () => 动.开通前已发货动作(项目id));
  const 退 = (原因: string) => 以(财务, () => 动.退回开通前已发货动作(项目id, 原因));
  const 话 = async (u: 人) => (await 读(u))?.退回话;
  const 到老单 = async () => { await 开(true); await 记启用时间(T0); await 合同(new Date(1_000_000_000_000)); };
  it("退回后两边各一行，只出最近一次；别人照旧没有卡；重填后收起", async () => {
    await 到老单();
    expect(await 读(财务)).toBeNull(); // 没退回过：不出空卡
    expect(await 标()).toMatchObject({ ok: true });
    expect(await 话(销售)).toBeUndefined();
    expect(await 退("编造原因一")).toMatchObject({ ok: true });
    expect(await 话(销售)).toBe("财务退回开通前已发货：编造原因一");
    expect(await 话(财务)).toBe("已退回：编造原因一");
    expect(await 能的(财务)).toEqual([]); // 只留这一行
    expect(await 读(别的销售)).toBeNull();
    expect(await 读(管)).toBeNull();
    await 回到备货();
    expect(await 标()).toMatchObject({ ok: true });
    for (const u of [销售, 财务]) expect(await 话(u)).toBeUndefined();
    expect(await 退("编造原因二")).toMatchObject({ ok: true });
    expect(await 话(财务)).toBe("已退回：编造原因二");
  });
  it("退回后改走发货申请：两边的退回行也收起", async () => {
    await 到老单();
    await 标();
    await 退("编造原因");
    await 回到备货();
    expect(await 以(销售, () => 动.需要发货动作(项目id, 表单()))).toMatchObject({ ok: true });
    for (const u of [销售, 财务]) expect(await 话(u)).toBeUndefined();
  });
  it("老单原因是空的：不出这行，不出空卡", async () => {
    await 到老单();
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, preShipped: false, preShippedBackAt: T0 } });
    expect(await 读(财务)).toBeNull();
    expect(await 话(销售)).toBeUndefined();
  });
});

describe("放行", () => {
  const 放 = (id: string, version: string, 补: Record<string, unknown> = {}, u: 人 = 财务) => 以(u, () => 动.放行发货动作(项目id, id, { version, verdict: "同意", ...补 }));
  it("页面上那一版旧了：拒", async () => {
    await 开(true); const id = await 到待放行();
    const 旧 = (await 当前()).版本;
    await 以(销售, () => 动.改发货申请动作(项目id, id, { ...表单(), address: "另一个编造地址" }));
    expect(await 放(id, 旧, { confirmUnjudged: true })).toEqual({ ok: false, error: "内容刚改过，刷新再看" });
  });
  it("没付款阶段判不了：摆合同总额和已收、写原因；不带确认被拒，带了过", async () => {
    await 开(true); const id = await 到待放行();
    const 数 = (await 读(财务))!.摆数!;
    expect(数).toMatchObject({ 款齐: null, 按币: [{ 币种: "CNY", 合同总额: 10000, 发货前应收: null }] });
    expect(数.不自动判).toBeTruthy();
    const 版 = (await 当前()).版本;
    expect((await 放(id, 版)).ok).toBe(false);
    expect(await 放(id, 版, { confirmUnjudged: true })).toMatchObject({ ok: true });
  });
  it("换了币种结算：不许当齐", async () => {
    await 开(true); await 段(1000, 10000, "USD"); const id = await 到待放行();
    expect((await 读(财务))!.摆数!.款齐).not.toBe(true);
    expect((await 放(id, (await 当前()).版本)).ok).toBe(false);
  });
  it("款齐：不用确认就过", async () => {
    await 开(true); await 段(3000, 3000);
    // 付款阶段录全（合计 = 合同 10000）才判得了款齐；尾款发货后收
    await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 2, name: "尾款", amount: 7000, currency: "CNY", triggerEvent: "验收", beforeShip: false, source: "手填" } });
    const id = await 到待放行();
    expect((await 读(财务))!.摆数).toMatchObject({ 款齐: true, 按币: [{ 发货前应收: 3000, 已收: 3000, 还差: 0 }] });
    expect(await 放(id, (await 当前()).版本)).toMatchObject({ ok: true });
  });
  it("别的销售直接调动作：放行、撤回、取消、签收都被拒", async () => {
    await 开(true); const id = await 到待放行();
    const 版 = (await 当前()).版本;
    expect((await 放(id, 版, { confirmUnjudged: true }, 别的销售)).ok).toBe(false);
    expect((await 放(id, 版, { confirmUnjudged: true }, 销售)).ok).toBe(false);
    for (const fn of [() => 动.撤回发货动作(项目id, id, "编造"), () => 动.取消发货动作(项目id, id, "编造"), () => 动.签收动作(项目id, id)]) expect((await 以(别的销售, fn)).ok).toBe(false);
    expect((await 当前()).status).toBe("待放行");
  });
});

describe("总开关关着", () => {
  it("照旧：不下发发货卡，动作不办", async () => {
    await 开(false);
    expect(await 读(销售)).toBeNull();
    expect(await 读(财务)).toBeNull();
    expect((await 以(销售, () => 动.需要发货动作(项目id, 表单()))).ok).toBe(false);
  });
});

describe("第一批发出去，签收前能提第二批（T-1387）", () => {
  const 单 = (id: string) => prisma.entShipment.findUniqueOrThrow({ where: { id } });
  const 物流 = async () => (await 看全部(() => prisma.project.findUniqueOrThrow({ where: { id: 项目id } }))).logisticsStatus;
  const 批 = async (seq: number, status: string, 补: object = {}) => (await prisma.entShipment.create({ data: { projectId: 项目id, seq, status, method: "叫车", content: `第${seq}批货`, address: "编造地址", receiverName: "收货甲", receiverPhone: "13800000009", requestedById: 销售.id, requestedAt: T0, createdById: 销售.id, createdAt: T0, ...(status === "已发货" ? { shippedAt: T0 } : {}), ...补 } as never })).id;
  beforeEach(async () => {
    await 开(true);
    await 看全部(() => prisma.project.update({ where: { id: 项目id }, data: { node: "物流运输", stockStatus: "已备货", logisticsStatus: "运输中" } }));
  });

  it("第一批已发货：能提第二批，也还能签第一批", async () => {
    const 一 = await 批(1, "已发货");
    expect(await 能的(销售)).toEqual(expect.arrayContaining(["提", "签收"]));
    const r = await 以(销售, () => 动.需要发货动作(项目id, 表单()));
    expect(r).toMatchObject({ ok: true });
    expect(await prisma.entShipment.count({ where: { projectId: 项目id } })).toBe(2);
    expect((await 单(一)).status).toBe("已发货");
    const d = (await 读(销售))!;
    expect(d.单们.find((x) => x.id === d.当前)!.seq).toBe(2);
    expect(d.能.签收).toBe(true);
    expect(d.能.提).toBe(false);
  });
  it.each(["待备货", "待放行", "已安排"])("第一批还在 %s：照旧不能另提", async (态) => {
    await 批(1, 态);
    expect(await 能的(销售)).not.toContain("提");
    expect((await 以(销售, () => 动.需要发货动作(项目id, 表单()))).ok).toBe(false);
    expect(await prisma.entShipment.count({ where: { projectId: 项目id } })).toBe(1);
  });
  it("两批都发出：先签哪批都行；没签完项目不算签收，签完才算", async () => {
    const 一 = await 批(1, "已发货"), 二 = await 批(2, "已发货");
    expect(await 以(销售, () => 动.签收动作(项目id, 二))).toMatchObject({ ok: true });
    expect((await 单(一)).status).toBe("已发货");
    expect(await 物流()).toBe("运输中");
    expect((await 读(销售))!.能.签收).toBe(true);
    expect(await 以(销售, () => 动.签收动作(项目id, 一))).toMatchObject({ ok: true });
    expect(await 物流()).toBe("已签收");
  });
  it("签了第一批、第二批又取消：项目补成已签收", async () => {
    const 一 = await 批(1, "已发货"), 二 = await 批(2, "待备货");
    expect(await 以(销售, () => 动.签收动作(项目id, 一))).toMatchObject({ ok: true });
    expect(await 物流()).toBe("运输中");
    expect(await 以(销售, () => 动.取消发货动作(项目id, 二, "不发了"))).toMatchObject({ ok: true });
    expect(await 物流()).toBe("已签收");
  });
  it("第一批还没签、第二批取消：项目仍在运输中", async () => {
    await 批(1, "已发货"); const 二 = await 批(2, "待备货");
    expect(await 以(销售, () => 动.取消发货动作(项目id, 二, "不发了"))).toMatchObject({ ok: true });
    expect(await 物流()).toBe("运输中");
    expect(await 能的(销售)).toEqual(expect.arrayContaining(["提", "签收"]));
  });
});
