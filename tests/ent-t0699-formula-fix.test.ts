/**
 * T-0699 U2：提成公式接上固定、补固定、提成卡、隐藏与必填、撤销、核对表预演；顺带「分了溢价档的人停用后退回业务线比例」。
 * 数据都是编的；时间用注入的固定时钟（基 + 分钟）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 视图: false, user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图外部拒: async () => (mocks.视图 ? { ok: false, error: "切换视图里不给" } : null) }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认结算, 撤销确认结算 } from "@/packs/finance/lib/settle-write";
import { 没固定的原因 } from "@/packs/finance/lib/settle-unfixed";
import { 退回已更正提成动作, 补固定动作, 没固定原因, 公式补齐了话, 公式补上就固定话, 公式补齐还没固定话, 公式没固定找谁话 } from "@/lib/project/settle-words";
import { 算固定, 读项目提成, 读底价提示, 提醒补底价, 存项目底价, 更正实际提成, 底价对我隐藏们, 节点变了的提成 } from "@/packs/finance/lib/commission-db";
import { 读底价格, 底价没填话 } from "@/packs/finance/lib/base-price-required";
import { 汇率补上补固定 } from "@/packs/finance/lib/commission-fx-autofix";
import { 读公式试算 } from "@/packs/finance/lib/commission-formula-trial";
import { 存提成公式 } from "@/packs/finance/lib/commission-formula-db";
import { 固定行说明, 规整按人提成比例 } from "@/packs/finance/lib/commission";
import { 算公式, 读公式快照, type 公式, type 公式项id } from "@/packs/finance/lib/commission-formula";
import { 没算出来的提成 } from "@/packs/finance/lib/agent/commission-unfixed";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 财务: 人, 销管: 人, 甲: 人, 乙: 人;
let pid = "", 客户id = "", 费 = "", 密费 = "";
const 时 = (分: number) => new Date(1_700_013_600_000 + 分 * 60_000); // 固定基准毫秒，不代表哪一天
const 比例键 = "entCommissionRatesByUser", 公式键 = "entCommissionFormulaByUser";
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 写 = async (key: string, v: unknown) => {
  const value = JSON.stringify(v);
  await prisma.setting.upsert({ where: { key }, update: { value }, create: { key, value } });
  invalidateSettingsCache();
};
const 行 = (id = pid) => prisma.entCommission.findUniqueOrThrow({ where: { projectId: id } });
const 项 = (id = pid) => prisma.project.findUniqueOrThrow({ where: { id } });
const 改项 = (data: Record<string, unknown>) => prisma.project.update({ where: { id: pid }, data });
const 卡 = async (u: 人 = 管, 组员: string[] = []) => (await 以(u, async () => 读项目提成(u, await 项(), 组员, await 权限组织(), () => "某人", prisma)))!;
const 确认 = async (分 = 1) => { const p = await 项(), c = await prisma.entCommission.findUnique({ where: { projectId: pid } }); return 以(财务, () => 确认结算(财务, pid, { 结算金额: p.settleAmount!, 币种: p.settleCurrency!, 底价: c?.basePrice ?? null }, 时(分))); };
const 撤 = async (分: number) => 以(管, async () => 撤销确认结算(管, pid, "编造原因", (await 项()).settleConfirmedAt!.getTime(), 时(分)));
const 因 = async () => 没固定的原因(prisma, await 项());

type 简 = [比例: number, ...项们: string[]];
/** 「-居间费」= 减；不带号 = 加 */
const 式 = (行们: 简[], 下限: number | null = null, 上限: number | null = null): 公式 => ({
  行: 行们.map(([比例, ...们]) => ({ 比例, 项们: 们.map((x) => (x.startsWith("-") ? { 项: x.slice(1) as 公式项id, 号: "-" as const } : { 项: x as 公式项id, 号: "+" as const })) })), 下限, 上限,
});
const 底加溢 = () => 式([[2, "底价"], [30, "结算金额", "-底价", "-居间费"]]);
const 不用底 = () => 式([[10, "结算金额", "-居间费"]]);
const 选公式 = async (f: 公式, 别: Record<string, unknown> = {}, 版本 = 1) => { await 写(比例键, { [甲.id]: { 口径: "公式", ...别 } }); await 写(公式键, { [甲.id]: { 版本, ...f } }); };

const 原财务 = [...开票列表财务];
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache(); 清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  财务 = await 造人("fin", "测试财务", "SALES", "admin");
  销管 = await 造人("mgr", "测试销管", "SALES", "sales_mgr");
  甲 = await 造人("s1", "测试甲", "SALES", "sales");
  乙 = await 造人("s2", "测试乙", "SALES", "sales");
  await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 销管.id } });
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 甲.id } })).id;
  pid = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 100000, contractCurrency: "CNY", brokerFee: 5000, settleAmount: 100000, settleCurrency: "CNY", settleStatus: "待确认" } })).id;
  await prisma.projectMember.create({ data: { projectId: pid, userId: 乙.id, inviteStatus: "JOINED" } });
  await prisma.entCommission.create({ data: { projectId: pid, basePrice: 70000, basePriceCurrency: "CNY", updatedById: 甲.id } });
  费 = (await prisma.entCustomFeeField.create({ data: { name: "编造运费", fillRoles: "[\"sales\"]" } })).id;
  密费 = (await prisma.entCustomFeeField.create({ data: { name: "编造密费", fillRoles: "[\"director\"]", viewRoles: "[\"director\"]" } })).id;
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => {
  开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id);
  vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存();
});

describe("没选公式的人：别人配了公式、库里多一份公式，算法和固定结果一字不变", () => {
  it.each([["两段", { 底价比例: 3 }, { fixedTotal: 11100, fixedMode: null, fixedBase: 70000, fixedRateBase: 3, fixedRatePremium: 30, fixedCurrency: null }],
    ["结算金额", { 口径: "结算金额", 结算金额比例: 5 }, { fixedTotal: 5000, fixedMode: "结算金额", fixedRateAmount: 5, fixedCurrency: "CNY" }],
    ["溢价分档", { 溢价分档: [{ 起: 0, 比例: 30 }, { 起: 10000, 比例: 40 }] }, { fixedTotal: 12400, fixedMode: null, fixedRatePremium: null }]])("%s", async (_名, 比例, 应) => {
    await 写(比例键, { [甲.id]: 比例 });
    const 前 = await Promise.all([管, 甲, 销管].map((u) => 卡(u)));
    await 写(公式键, { [甲.id]: { 版本: 1, ...底加溢() }, [乙.id]: { 版本: 1, ...底加溢() } });
    await 写(比例键, { [甲.id]: 比例, [乙.id]: { 口径: "公式" } });
    expect(await Promise.all([管, 甲, 销管].map((u) => 卡(u)))).toEqual(前);
    for (const t of 前) expect(Object.keys(t)).not.toEqual(expect.arrayContaining(["公式"]));
    expect(await 确认()).toMatchObject({ 固定了提成: true });
    expect(await 行()).toMatchObject({ ...应, fixedFormula: null });
  });
});

describe("固定、快照、改公式不影响已固定的", () => {
  it("用例 3：确认结算按公式固定 1,400 + 7,500 = 8,900，快照齐；改公式、改居间费、换口径后读卡一分不变", async () => {
    await 选公式(底加溢());
    expect((await 卡()).公式?.预估).toMatchObject({ 合计: 8900 });
    expect(await 确认()).toMatchObject({ ok: true, 固定了提成: true });
    const c = await 行();
    expect(c).toMatchObject({ fixedAt: 时(1), fixedDeal: 100000, fixedBase: 70000, fixedTotal: 8900, fixedMode: "公式", fixedCurrency: "CNY", fixedRateBase: null, fixedRatePremium: null, fixedRateAmount: null });
    expect(读公式快照(c.fixedFormula)).toMatchObject({ 版本: 1, 夹前合计: 8900, 合计: 8900, 行: [{ 基数: 70000, 提成: 1400 }, { 基数: 25000, 提成: 7500, 项们: [{ 项: "结算金额", 值: 100000 }, { 项: "底价", 值: 70000 }, { 项: "居间费", 值: 5000 }] }] });
    const 前 = (await 卡()).公式?.实际;
    expect(前).toEqual({ 成交金额: 100000, 合计: 8900, 固定于: 时(1).toISOString(), 快照: 读公式快照(c.fixedFormula) });
    await 选公式(式([[50, "结算金额"]]), {}, 2);
    await 改项({ brokerFee: 1 });
    expect(await 卡()).toMatchObject({ 公式: { 实际: 前, 预估: { 合计: 50000 } }, 币种: "CNY", 每人: [{ 金额: 8900 }], 能更正: true });
    await 写(比例键, {});
    const t = await 卡();
    expect(t).toMatchObject({ 口径: "底价", 公式: { 实际: 前 }, 实际: null, 结算金额实际: null, 每人: [{ 金额: 8900 }] });
    expect(固定行说明(t)).toBe("赢单时按公式固定，这是换口径前固定的，已固定的不变");
    expect(await 行()).toEqual(c);
  });
  it("自定义费用、可开票金额、合同金额都取真的数；没填的按 0 并标出来；上下限夹得住", async () => {
    await prisma.entProjectFeeValue.create({ data: { fieldId: 费, projectId: pid, amount: 1000, currency: "CNY" } });
    await 改项({ contractAmount: 90000, contractCurrency: null });
    await 选公式(式([[10, "合同金额", `-费用:${费}`, `-费用:${密费}`], [1, "可开票金额"]], null, 9000));
    await 确认();
    // (90,000 − 1,000 − 0) × 10% + (90,000 − 5,000) × 1% = 9,750，最高 9,000
    const s = 读公式快照((await 行()).fixedFormula)!;
    expect([s.夹前合计, s.合计, (await 行()).fixedTotal, (await 行()).fixedBase]).toEqual([9750, 9000, 9000, null]);
    expect(s.行[0].项们.map((x) => [x.名, x.值, x.没填])).toEqual([["合同金额", 90000, undefined], ["编造运费", 1000, undefined], ["编造密费", 0, true]]);
  });
  it("商机进订单那一下也走同一条：结算没确认就不固定", async () => {
    await 选公式(不用底());
    await prisma.$transaction((tx) => 节点变了的提成(tx, pid, { phase: "商机", node: "首款支付" }, { phase: "订单", node: "生产备货" }, { id: 甲.id }));
    expect((await 行()).fixedAt).toBeNull();
  });
});

describe("用例 4：缺东西不固定、说清缺什么，绝不当 0；补齐后固定", () => {
  // 库里有财务看不到的「编造密费」：财务点确认，听到的和他提成卡上一样，不承诺补上就固定（T-0836）
  it("没底价：不固定；负责人补上底价那一刻固定", async () => {
    await prisma.entCommission.deleteMany();
    await 选公式(底加溢());
    expect(await 确认()).toMatchObject({ 固定了提成: false, 没固定原因: `底价还没填；${公式补齐还没固定话}` });
    expect(await 卡()).toMatchObject({ 公式: { 预估: null, 用底价: true, 没数: 没固定原因.没底价 }, 待补底价: true, 每人: [{ 金额: null }] });
    expect(await 以(甲, () => 存项目底价(甲, pid, 70000, 时(2)))).toMatchObject({ ok: true, 固定了: true });
    expect((await 行()).fixedTotal).toBe(8900);
  });
  it("旧的底价没记币种 = 项目币种，不误报；记的是别的币种 = 不固定，提成卡提示重填", async () => {
    await prisma.entCommission.updateMany({ data: { basePriceCurrency: "USD" } });
    await 选公式(底加溢());
    expect(await 卡()).toMatchObject({ 公式: { 预估: null, 没数: expect.stringContaining("重填") }, 提示: expect.stringContaining("重填") });
    expect(await 确认()).toMatchObject({ 固定了提成: false, 没固定原因: `${没固定原因.币种对不上}；${公式补齐还没固定话}` });
    await prisma.entCommission.updateMany({ data: { basePriceCurrency: null } });
    await 撤(2);
    expect(await 确认(3)).toMatchObject({ 固定了提成: true });
  });
  it("合同金额空：不固定，写明合同金额没填、补齐会自动固定；补上、重新确认后固定", async () => {
    await 改项({ contractAmount: null });
    await 选公式(式([[10, "合同金额"]]));
    expect(await 确认()).toMatchObject({ 固定了提成: false, 没固定原因: `合同金额没填；${公式补齐还没固定话}` });
    await 改项({ contractAmount: 90000 });
    await 撤(2);
    expect(await 确认(3)).toMatchObject({ 固定了提成: true });
    expect((await 行()).fixedTotal).toBe(9000);
  });
  it("费用币种不同：不混着算、不固定，点名哪一项", async () => {
    await prisma.entProjectFeeValue.create({ data: { fieldId: 费, projectId: pid, amount: 10, currency: "USD" } });
    await 选公式(式([[10, "结算金额", `-费用:${费}`]]));
    expect((await 确认() as { 没固定原因?: string }).没固定原因).toContain("「编造运费」是 USD，结算是 CNY，没混着算");
    expect((await 行()).fixedAt).toBeNull();
  });
  it("一单几份合同、币种不一样：合同金额只是一部分，不拿它算", async () => {
    await 写能力开关("multi-contract", true);
    for (const [i, currency] of ["CNY", "USD"].entries()) await prisma.entProjectContract.create({ data: { projectId: pid, kind: "主合同", amount: 40000, currency, createdAt: 时(i) } });
    await 选公式(式([[10, "合同金额"]]));
    expect((await 卡()).公式?.没数).toContain("「合同金额」是 CNY、USD");
    await prisma.entProjectContract.updateMany({ where: { currency: "USD" }, data: { currency: "CNY" } });
    expect((await 卡()).公式?.预估?.合计).toBe(8000);
    await prisma.entProjectContract.updateMany({ data: { status: "作废" } });
    expect((await 卡()).公式, "全部作废 = 没填，不当成 0").toMatchObject({ 预估: null, 没数: "合同金额没填" });
    await 选公式(式([[30, "结算金额", "-可开票金额"]]), {}, 2);
    expect(await 确认()).toMatchObject({ 固定了提成: false, 没固定原因: expect.stringContaining("合同金额没填") });
    await 改项({ invoiceAmountOverride: 60000 });
    expect((await 卡()).公式?.预估?.合计, "手改过的可开票金额照用").toBe(12000);
    await 写能力开关("multi-contract", undefined);
  });
  it("外币设了最高：缺赢单日汇率不固定，汇率补上那一刻固定；没设上下限的不要汇率", async () => {
    await 改项({ currency: "USD", contractCurrency: "USD", settleCurrency: "USD" });
    await 选公式(式([[10, "结算金额"]], null, 7000));
    expect(await 确认()).toMatchObject({ 固定了提成: false, 没固定原因: expect.stringContaining("缺 USD 的赢单日汇率") });
    await 写能力开关("payment-fx", true);
    await prisma.entProjectFx.create({ data: { projectId: pid, currency: "USD", rate: 7, day: "D" } });
    expect(await prisma.$transaction((tx) => 汇率补上补固定(tx, 财务, pid, 时(5)))).toBe(true);
    expect(await 行()).toMatchObject({ fixedTotal: 1000, fixedCurrency: "USD", fixedAt: 时(5) });
    expect((await 卡()).币种).toBe("USD");
    await 写能力开关("payment-fx", undefined);
    await 选公式(式([[10, "结算金额"]]));
    expect((await 卡()).公式?.预估?.合计).toBe(10000);
  });
  it("确认了没固定：提成卡写缺什么、补齐那一刻自动固定；没赶上自动补的（库里直接补的）说要重新确认；藏底价的人不说缺什么", async () => {
    const 后 = async (u: 人 = 管) => (await 卡(u)).公式?.后;
    await 改项({ contractAmount: null });
    await 选公式(式([[10, "合同金额"]]));
    expect(await 后(), "还没确认").toBeUndefined();
    await 确认();
    expect((await 卡()).公式).toMatchObject({ 预估: null, 没数: "合同金额没填", 后: 公式补上就固定话 });
    await 改项({ contractAmount: 90000 });
    expect((await 卡()).公式).toMatchObject({ 预估: { 合计: 9000 }, 后: 公式补齐了话 });
    expect(await 因()).toBe(公式补齐了话);
    await 写能力开关("settle-base-off", true);
    expect(await 后(甲)).toBe(公式没固定找谁话);
    await 写能力开关("settle-base-off", undefined);
    await 撤(2); await 确认(3);
    expect(await 后(), "固定了").toBeUndefined();
  });
  it("用例 5：引用的费用项停用了：不固定、不退回两段", async () => {
    await 选公式(式([[10, "结算金额", `-费用:${费}`]]), { 底价比例: 2 });
    await prisma.entCustomFeeField.update({ where: { id: 费 }, data: { enabled: false } });
    expect(await 确认()).toMatchObject({ 固定了提成: false, 没固定原因: expect.stringContaining("停用") });
    expect(await 卡()).toMatchObject({ 预估: null, 公式: { 预估: null, 没数: expect.stringContaining("停用") } });
  });
});

describe("用例 6：保存公式补固定", () => {
  const 存 = (f: 公式, 看到的: { 版本: number | null; 口径: "底价" | "公式" }, 分: number) => 以(财务, () => 存提成公式(财务, { [甲.id]: { 公式: f, 看到的 } }, 时(分)));
  it("配好那一刻给他名下待固定的补上、一单一条留痕；已固定的不动；就绪之后再改公式不补；没确认的不补", async () => {
    await 写(比例键, { [甲.id]: { 口径: "公式" } }); // 口径有了、公式缺着
    await 确认();
    const 旧单 = (await prisma.project.create({ data: { name: "编造订单二", customerId: 客户id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 1, settleAmount: 1, settleCurrency: "CNY", settleStatus: "已确认", settleConfirmedAt: 时(0) } })).id;
    await prisma.entCommission.create({ data: { projectId: 旧单, fixedAt: 时(0), fixedTotal: 123.45, fixedDeal: 1 } });
    const 没确认 = (await prisma.project.create({ data: { name: "编造订单三", customerId: 客户id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 1, settleAmount: 1, settleCurrency: "CNY", settleStatus: "待确认" } })).id;
    const 旧行 = await 行(旧单);
    expect(await 存(底加溢(), { 版本: null, 口径: "公式" }, 5)).toMatchObject({ ok: true, 补固定: [{ projectId: pid, 合计: 8900 }] });
    expect(await 行()).toMatchObject({ fixedTotal: 8900, fixedMode: "公式", fixedAt: 时(5) });
    expect(await 行(旧单)).toEqual(旧行);
    expect(await prisma.entCommission.findUnique({ where: { projectId: 没确认 } })).toBeNull();
    const 志 = await prisma.auditLog.findMany({ where: { action: 补固定动作 } });
    expect(志.map((x) => [x.entityId, x.userId])).toEqual([[pid, 财务.id]]);
    expect(JSON.stringify(志), "留痕不带底价").not.toContain("70000");
    await prisma.entCommission.deleteMany({ where: { projectId: pid } });
    await prisma.entCommission.create({ data: { projectId: pid, basePrice: 70000 } });
    expect(await 存(不用底(), { 版本: 1, 口径: "公式" }, 6)).toMatchObject({ ok: true, 补固定: [] });
    expect((await 行()).fixedAt).toBeNull();
  });
  it("原来引用的费用项停用了、换掉它再存：算「没就绪 → 就绪」，补上", async () => {
    await 选公式(式([[10, `费用:${费}`]]));
    await prisma.entCustomFeeField.update({ where: { id: 费 }, data: { enabled: false } });
    await 确认();
    expect(await 存(不用底(), { 版本: 1, 口径: "公式" }, 5)).toMatchObject({ ok: true, 补固定: [{ 合计: 9500 }] });
  });
  it("保存前试算用的入口：给一条还没存的公式，只读、不写库", async () => {
    await 改项({ settleStatus: "已确认", settleConfirmedAt: 时(0) });
    expect(await 算固定(prisma as never, pid, 时(1), undefined, { 版本: 1, ...底加溢() })).toMatchObject({ 数据: { fixedTotal: 8900, fixedMode: "公式" } });
    expect((await 行()).fixedAt).toBeNull();
  });
});

describe("用例 7、8：谁看得到、谁填、要不要求填", () => {
  const 密 = /70000|"底价"|"项们"|"基数"|快照/;
  it("公式用到底价：视同按底价提成——本人看全、能填、要求填；销售管理、组员只有合计", async () => {
    await 选公式(底加溢());
    for (const 隐 of [undefined, true]) {
      await 写能力开关("settle-base-off", 隐);
      for (const u of [管, 财务, 甲]) {
        const t = await 卡(u);
        expect(t.公式?.预估?.快照?.行, u.name).toHaveLength(2);
        expect([t.公式?.用底价, t.公式?.算式], u.name).toEqual([true, "提成 = 结算底价的 2%，加上（结算金额减结算底价减居间费）的 30%"]);
      }
      for (const u of [销管, 乙]) {
        const t = await 卡(u, [乙.id]);
        expect(t.公式?.预估?.合计, u.name).toBe(8900);
        if (!隐) { expect(t.公式?.预估?.快照, u.name).toBeDefined(); continue; }
        expect(t).toMatchObject({ 隐底价: true, 预估合计: 8900, 公式: { 预估: { 合计: 8900 } }, 项目底价: null });
        expect(JSON.stringify([t.公式, t.预估, t.比例])).not.toMatch(密);
      }
    }
    expect([...await 底价对我隐藏们(甲, [甲.id], await 权限组织(), prisma)]).toEqual([[甲.id, false]]);
    await prisma.entCommission.deleteMany();
    expect(await 读底价格(prisma, pid)).toEqual({ 填了: false, 不要: false });
    expect(await 以(甲, async () => 读底价提示(甲, await 项(), await 权限组织(), prisma))).toEqual({ 能填: true, 本人: true });
    expect(await 卡(甲)).toMatchObject({ 能填底价: true, 本人填: { 币: "CNY" }, 待补底价: true });
    expect(await 底价没填话(prisma, 甲, await 项(), await 权限组织())).toContain("直接填");
    expect(await 提醒补底价(prisma, pid)).toBe(1);
  });
  it("公式没用到底价：同结算金额口径——不要求填、不催；隐藏开着本人只有合计、不能填", async () => {
    await 选公式(不用底());
    await prisma.entCommission.deleteMany();
    expect(await 读底价格(prisma, pid)).toEqual({ 填了: false, 不要: true });
    expect(await 提醒补底价(prisma, pid)).toBe(0);
    expect(await 以(甲, async () => 读底价提示(甲, await 项(), await 权限组织(), prisma))).toBeNull();
    expect((await 卡(甲)).公式?.预估?.快照).toBeDefined();
    await 写能力开关("settle-base-off", true);
    const t = await 卡(甲);
    expect(t).toMatchObject({ 隐底价: true, 能填底价: false, 公式: { 预估: { 合计: 9500 } }, 预估合计: 9500 });
    expect(JSON.stringify(t.公式)).toBe('{"预估":{"合计":9500}}');
    expect([...await 底价对我隐藏们(甲, [甲.id], await 权限组织(), prisma)]).toEqual([[甲.id, true]]);
  });
  it("固定时用了底价、现在的公式不用：隐藏开着本人只见合计", async () => {
    await 选公式(底加溢()); await 确认(); await 选公式(不用底(), {}, 2);
    await 写能力开关("settle-base-off", true);
    const t = await 卡(甲);
    expect(t.公式?.实际).toEqual({ 成交金额: 100000, 合计: 8900, 固定于: 时(1).toISOString() });
    expect(固定行说明(t)).toBe("赢单时按公式固定，已固定的不变；这里只给合计");
    expect((await 卡(财务)).公式?.实际?.快照).toBeDefined();
  });
  it("公式里有看不到的费用项：预估、固定行都只有合计；算不出时也不说是哪一项", async () => {
    await 选公式(式([[10, "结算金额", `-费用:${密费}`]]));
    expect((await 卡(管)).公式?.预估?.快照).toBeDefined();
    for (const u of [甲, 销管]) expect((await 卡(u)).公式, u.name).toEqual({ 预估: { 合计: 10000 } });
    await prisma.entProjectFeeValue.create({ data: { fieldId: 密费, projectId: pid, amount: 10, currency: "USD" } });
    expect((await 卡(管)).公式?.没数).toContain("编造密费");
    const t = await 卡(甲);
    expect(t.公式?.没数).toBeTruthy();
    expect(JSON.stringify(t)).not.toMatch(/编造密费|USD/);
    await 确认();
    const 问 = (u: 人) => 以(u, () => 没算出来的提成(u.id, [pid], {}, true));
    expect(JSON.stringify(await 问(管))).toContain("编造密费");
    expect(JSON.stringify(await 问(甲))).not.toMatch(/编造密费|USD/);
    await prisma.entProjectFeeValue.deleteMany();
    await 撤(2); await 确认(3);
    expect((await 卡(甲)).公式?.实际).toEqual({ 成交金额: 100000, 合计: 10000, 固定于: 时(3).toISOString() });
  });
});

describe("设置页：选真实项目试算、存之前数会固定几个", () => {
  it("只列他名下在推的，取值和提成卡同一份，缺什么写什么；会固定的条数、合计和真存一次对得上；一个字不写", async () => {
    await 改项({ settleStatus: "已确认", settleConfirmedAt: 时(0), name: "编造订单一" });
    const 基 = { customerId: 客户id, creatorId: 甲.id, node: "生产备货", amount: 1 };
    await prisma.project.create({ data: { ...基, name: "编造商机", ownerId: 甲.id, phase: "商机" } });
    await prisma.project.create({ data: { ...基, name: "编造别人的", ownerId: 乙.id, phase: "订单" } });
    await prisma.project.create({ data: { ...基, name: "编造已结清", ownerId: 甲.id, phase: "订单", result: "交付结清" } });
    const 前 = await prisma.entCommission.findMany();
    const r = await 以(财务, () => 读公式试算(财务, 甲.id, 底加溢()));
    if (!r.ok) throw new Error(r.error);
    expect(r.项目们.map((x) => x.名).sort()).toEqual(["编造商机", "编造订单一"].sort());
    const 一 = r.项目们.find((x) => x.id === pid)!;
    expect(算公式({ 版本: 1, ...底加溢() }, 一.取值)).toMatchObject({ ok: true, 快照: { 合计: 8900 } });
    expect([一.缺, r.项目们.find((x) => x.id !== pid)!.缺]).toEqual([["编造运费", "编造密费"], ["结算底价", "合同金额", "可开票金额", "居间费", "编造运费", "编造密费"]]);
    expect(r.会固定).toEqual({ 当场: true, 条数: 1, 合计: [{ 币种: "CNY", 数: 8900 }], 没数到: 0 });
    expect(await prisma.entCommission.findMany()).toEqual(前);
    expect(await 以(财务, () => 存提成公式(财务, { [甲.id]: { 公式: 底加溢(), 看到的: { 版本: null, 口径: "底价" } } }, 时(5)))).toMatchObject({ 补固定: [{ projectId: pid, 合计: 8900 }] });
    expect(await 以(财务, () => 读公式试算(财务, 甲.id, 不用底()))).toMatchObject({ 会固定: { 当场: false, 条数: 0 } });
  });
  it("公式早配好、单子缺底价没固定：换成不用底价的公式，保存前说会固定 1 个、存完就固定；原公式算得出的那单不动（T-1633）", async () => {
    await 选公式(底加溢());
    const 一 = await 项();
    const { id: 二 } = await prisma.project.create({ data: { name: "编造订单二", customerId: 客户id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 一.amount, currency: 一.currency, contractAmount: 一.contractAmount, contractCurrency: 一.contractCurrency, settleAmount: 一.settleAmount, settleCurrency: 一.settleCurrency, settleStatus: "已确认", settleConfirmedAt: 时(0) } });
    await 改项({ settleStatus: "已确认", settleConfirmedAt: 时(0) });
    await prisma.entCommission.create({ data: { projectId: 二, updatedById: 甲.id } }); // 没填底价
    const r = await 以(财务, () => 读公式试算(财务, 甲.id, 不用底()));
    expect(r).toMatchObject({ 会固定: { 当场: true, 条数: 1 } });
    const 存 = await 以(财务, () => 存提成公式(财务, { [甲.id]: { 公式: 不用底(), 看到的: { 版本: 1, 口径: "公式" } } }, 时(5)));
    expect(存).toMatchObject({ ok: true, 补固定: [{ projectId: 二 }] });
    expect((await 行(二)).fixedAt).not.toBeNull();
    expect((await 行()).fixedAt).toBeNull();
  });
  it("销售、销售管理不给；切换视图不给；「每人选」没开不给；公式不对回那句话", async () => {
    for (const u of [甲, 销管]) expect(await 以(u, () => 读公式试算(u, 甲.id)), u.name).toEqual({ ok: false, error: "没有权限改提成公式" });
    mocks.视图 = true;
    expect(await 以(管, () => 读公式试算(管, 甲.id))).toEqual({ ok: false, error: "切换视图里不给" });
    mocks.视图 = false;
    expect(await 以(管, () => 读公式试算(管, 甲.id, 式([[101, "底价"]])))).toMatchObject({ ok: false, error: expect.stringContaining("第 1 行") });
    await 写能力开关("settle-pick", undefined);
    expect(await 以(管, () => 读公式试算(管, 甲.id))).toMatchObject({ ok: false });
  });
});

describe("用例 9：撤销确认", () => {
  it("清掉快照；没更正过的不多留痕；更正过的按快照重算、留一条；再确认按当时的公式", async () => {
    await 选公式(底加溢()); await 确认();
    expect(await 撤(2)).toMatchObject({ ok: true, 退回提成: 1 });
    expect(await 行()).toMatchObject({ fixedAt: null, fixedTotal: null, fixedMode: null, fixedFormula: null, fixedCurrency: null, basePrice: 70000 });
    const 痕 = () => prisma.auditLog.findMany({ where: { action: 退回已更正提成动作 } });
    expect(await 痕()).toHaveLength(0);
    await 确认(3);
    expect(await 以(管, () => 更正实际提成(管, pid, 8000, "编造更正"))).toMatchObject({ ok: true, 变了: true });
    expect((await 卡()).公式?.实际).toMatchObject({ 合计: 8000, 按算式: 8900 });
    await 选公式(不用底(), {}, 2);
    await 撤(4);
    expect((await 痕()).map((x) => JSON.parse(x.detail!))).toEqual([expect.objectContaining({ 原金额: 8000, 按算式: 8900, 币种: "CNY" })]);
    await 确认(5);
    expect((await 行()).fixedTotal).toBe(9500);
  });
});

describe("分了溢价档的人停用后（T-0698 的现有毛病）", () => {
  const 档 = [{ 起: 0, 比例: 30 }, { 起: 10000, 比例: 40 }];
  const 停用 = async () => { await prisma.user.update({ where: { id: 甲.id }, data: { active: false } }); invalidateSettingsCache(); 忘掉企业版范围(); };
  it("订单还在他名下：确认结算仍按他自己的底价比例和档固定，不退回业务线；提成卡预估一致", async () => {
    await 写(比例键, { [甲.id]: { 底价比例: 3, 溢价分档: 档 } });
    await 停用();
    // 70,000 × 3% + 10,000 × 30% + 20,000 × 40% = 13,100（业务线是 1,400 + 9,000）
    expect((await 卡()).预估?.合计).toBe(13100);
    expect(await 确认()).toMatchObject({ 固定了提成: true });
    expect(await 行()).toMatchObject({ fixedTotal: 13100, fixedPremiumTiers: JSON.stringify(档) });
  });
  it("停用之前已固定的一分不动；档位表坏了的停用后照样不出数", async () => {
    await 写(比例键, { [甲.id]: { 溢价分档: 档 } });
    await 确认();
    const 前 = await 行();
    await 停用();
    expect(await 卡()).toMatchObject({ 实际: { 合计: 前.fixedTotal } });
    expect(await 行()).toEqual(前);
    expect(规整按人提成比例({ u: { 溢价分档: "坏" } })).toEqual({ u: { 溢价分档坏: true } });
  });

});
