/** 财务包看板发通知、留操作记录改走写口：改前改后逐条相同（快照在改之前的代码上存的）。数据全是编的，时钟固定注入 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 发起变更, 撤回变更 } from "@/packs/finance/lib/board/contract-change-db";
import { 丢单撤变更, 丢单撤开票申请 } from "@/packs/finance/lib/board/change-lost";
import { 取消叫停发货, 取消提醒提成, 取消后对一下 } from "@/packs/finance/lib/board/cancel-tell";
import { 财务提醒扫一遍, 忘掉财务提醒节流 } from "@/packs/finance/lib/board/due-remind";
import { 记推过, 记放行时已过, 放行时已过, 记放行前货, 放行前的货 } from "@/packs/finance/lib/board/shipment-push";

const T0 = 1_900_000_000_000, 天 = 86_400_000;
/** T0 + n 天的北京 10:46 */
const 第 = (n: number) => new Date(T0 + n * 天 + 9 * 3_600_000);
const 人们 = [["s1", "sales"], ["fin", "admin"], ["make", "production"]] as const;
const 销 = { id: "s1", name: "名s1", email: "s1@x", role: "SALES" };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(第(0));
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); 忘掉财务提醒节流(); vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const [id, bizRole] of 人们) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@x`, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole } });
  }
  开票列表财务.add("fin");
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, ["fin"]);
  await prisma.customer.create({ data: { id: "c1", name: "编造客户一", phone: "13900000001", salesOwnerId: "s1" } });
  await prisma.project.create({ data: { id: "p1", name: "编造订单一", customerId: "c1", ownerId: "s1", creatorId: "s1", phase: "订单", node: "签订合同", contractAmount: 100, contractCurrency: "CNY" } });
  await prisma.entProjectContract.create({ data: { id: "k1", projectId: "p1", kind: "主合同", amount: 100, currency: "CNY" } });
  忘掉企业版范围();
  await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", true); await 写能力开关(能力表.多合同, true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
});
afterEach(() => { 开票列表财务.delete("fin"); vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

/** 随机生成的编号换成固定记号，行按内容排 */
const 抹 = (行们: unknown[]) => 行们.map((x) => JSON.stringify(x).replace(/c[a-z0-9]{24}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "<id>")
  // 快照里不留日历日期：写成离注入时刻差几毫秒
  .replace(/\d{4}-\d\d-\d\dT[\d:.]+Z/g, (t) => `T0+${Date.parse(t) - T0}`)
  .replace(/\d{4}-\d\d-\d\d/g, (d) => `<第${Date.parse(d) / 天 - Math.floor((T0 + 8 * 3_600_000) / 天)}天>`)).sort();
async function 现状() {
  const 通知 = await prisma.entNotice.findMany({ select: { userId: true, dedupeKey: true, kind: true, title: true, body: true, link: true, readAt: true, createdAt: true, feishuStatus: true, feishuError: true } });
  const 记录 = await prisma.auditLog.findMany({ where: { entity: "Project" }, select: { userId: true, userName: true, action: true, entityId: true, summary: true, detail: true } });
  // 没传时刻的行由库按真实时钟填，每次跑都不同：只留注入时刻的值
  const 注 = new Set(Array.from({ length: 12 }, (_, n) => 第(n).getTime()));
  return { 通知: 抹(通知.map((x) => ({ ...x, createdAt: 注.has(x.createdAt.getTime()) ? x.createdAt : "库填" }))), 记录条数: 记录.length, 记录: 抹(记录) };
}
const 种变更和申请 = async () => {
  await prisma.entContractChange.create({ data: { id: "ch1", projectId: "p1", contractId: "k1", kind: "改金额", status: "待审", oldAmount: 100, newAmount: 120, newCurrency: "CNY", reason: "编造", byUserId: "s1" } });
  await prisma.entInvoiceRequest.create({ data: { id: "iq1", projectId: "p1", title: "编造抬头", invoiceKind: "普票", amount: 10, currency: "CNY", byUserId: "s1" } });
  for (const [dedupeKey, userId] of [["contract-change:ch1:待审:1", "fin"], ["invoice-ask:iq1", "fin"], ["ship-ready:sh1", "make"]] as const)
    await prisma.entNotice.create({ data: { userId, dedupeKey, kind: "财务待办", title: "原来那条", body: "", link: "/" } });
};
const 丢 = () => prisma.project.update({ where: { id: "p1" }, data: { result: "丢单" } });
const 取消 = async () => {
  await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "编造取消类" } });
  await prisma.project.update({ where: { id: "p1" }, data: { result: "异常状态", exceptionCategoryId: "dispute-cancel" } });
};

describe("财务看板改走写口：通知和操作记录逐条不变", () => {
  it("丢单撤变更和开票申请，连跑两次还是那几条", async () => {
    await 种变更和申请(); await 丢();
    const 跑 = () => prisma.$transaction(async (tx) => { await 丢单撤变更(tx, "p1", "s1", 第(1)); await 丢单撤开票申请(tx, "p1", "s1", 第(1)); });
    await 跑(); await 跑();
    expect(await 现状()).toMatchSnapshot();
  });
  it("事务中途失败：通知和操作记录一起退回", async () => {
    await 种变更和申请(); await 丢();
    const 前 = await 现状();
    await expect(prisma.$transaction(async (tx) => {
      await 丢单撤变更(tx, "p1", "s1", 第(1)); await 丢单撤开票申请(tx, "p1", "s1", 第(1));
      await 记推过(tx, 销, "p1", "编造单", { phase: "订单", node: "生产备货" }, { phase: "订单", node: "物流运输" });
      throw new Error("中途失败");
    })).rejects.toThrow("中途失败");
    expect(await 现状()).toEqual(前);
  });
  it("取消叫停发货、提醒提成，恢复后收起，再取消再发", async () => {
    await 种变更和申请(); await 取消();
    await prisma.entShipment.create({ data: { id: "sh1", projectId: "p1" } });
    const 跑 = (原: boolean, n: number) => prisma.$transaction(async (tx) => {
      await 取消叫停发货(tx, "p1", 原, 第(n));
      await 取消提醒提成(tx, "p1", 原 ? "异常状态" : null, { 算定于: 第(0), 线下结清于: null }, 第(n));
    });
    await 跑(false, 1); await 跑(true, 2);
    expect(await 现状()).toMatchSnapshot("取消");
    await prisma.project.update({ where: { id: "p1" }, data: { result: null, exceptionCategoryId: null } });
    await 跑(true, 3);
    expect(await 现状()).toMatchSnapshot("恢复");
    await 取消(); await 跑(false, 4);
    expect(await 现状()).toMatchSnapshot("再取消");
  });
  it("取消后对数：发给财务和负责人，差额变了旧条让出键", async () => {
    await 取消();
    await prisma.entProjectFinance.create({ data: { projectId: "p1", cancelStatus: "已核", cancelKeepAmount: 10, cancelKeepCurrency: "CNY", cancelAt: 第(0) } });
    await prisma.entProjectInvoice.create({ data: { id: "iv1", projectId: "p1", amount: 30, currency: "CNY" } });
    await prisma.entProjectPayment.create({ data: { projectId: "p1", paidAt: 第(0), currency: "CNY", amount: 40, userId: "s1", confirmedAt: 第(0), confirmedById: "fin" } });
    await 取消后对一下("p1", 第(1));
    await prisma.entProjectInvoice.update({ where: { id: "iv1" }, data: { amount: 50 } });
    await 取消后对一下("p1", 第(2));
    expect(await 现状()).toMatchSnapshot();
  });
  it("到期提醒没人登录照样发，重跑不多发，收齐后合并行标已读", async () => {
    await prisma.entPaymentStage.create({ data: { id: "st1", projectId: "p1", sort: 1, name: "第1段", amount: 100, currency: "CNY", dueAt: 第(10) } });
    await 财务提醒扫一遍(第(10)); await 财务提醒扫一遍(第(10));
    expect(await 现状()).toMatchSnapshot("发出");
    await prisma.entProjectPayment.create({ data: { projectId: "p1", paidAt: 第(10), currency: "CNY", amount: 100, userId: "s1", confirmedAt: 第(10), confirmedById: "fin" } });
    await 财务提醒扫一遍(new Date(第(10).getTime() + 3_600_000));
    expect(await 现状()).toMatchSnapshot("收齐");
  });
  it("发货带节点的记号：记下、查得到", async () => {
    await prisma.entShipment.create({ data: { id: "sh1", projectId: "p1", status: "已发货" } });
    await prisma.project.update({ where: { id: "p1" }, data: { logisticsStatus: "运输中", trackingNo: "编造单号" } });
    const 查 = await prisma.$transaction(async (tx) => {
      await 记推过(tx, 销, "p1", "sh1", { phase: "订单", node: "生产备货" }, { phase: "订单", node: "物流运输" });
      await 记放行时已过(tx, 销, "p1", "sh1", 第(1));
      await 记放行前货(tx, 销, "p1", "sh1", 第(1));
      return [await 放行时已过(tx, "p1", "sh1", 第(1)), await 放行时已过(tx, "p1", "sh1", 第(2)), await 放行前的货(tx, "p1", "sh1", 第(1)), await 放行前的货(tx, "p1", "sh2", 第(1))];
    });
    expect({ 查, ...(await 现状()) }).toMatchSnapshot();
  });
  it("发起、撤回合同变更各留一条记录", async () => {
    const r = await 发起变更(销, "p1", { kind: "改金额", contractId: "k1", amount: 120, currency: "CNY", reason: "编造" }, 第(1)) as { id: string };
    await 撤回变更(销, r.id, "待审", 第(2));
    expect(await 现状()).toMatchSnapshot();
  });
});
