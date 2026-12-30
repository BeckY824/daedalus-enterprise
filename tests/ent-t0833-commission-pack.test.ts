/**
 * T-0833 / T-0823 / T-0830：按公式提成审后顺改、按结算金额提成的人停用后保留口径、客户合并日志遮提成。
 * 数据都是编的；时间用固定基准毫秒，不代表哪一天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 发起合并申请, 处理合并申请 } from "@/lib/enterprise/merge-request";
import { 确认结算 } from "@/packs/finance/lib/settle-write";
import { 没固定的原因 } from "@/packs/finance/lib/settle-unfixed";
import { 公式没固定找谁话, 没固定原因 } from "@/lib/project/settle-words";
import { 存项目费用值 } from "@/packs/finance/lib/fee-values";
import { 算法设置键 } from "@/packs/finance/lib/fee-algo";
import { 可开票金额 } from "@/lib/project/invoice-amount";
import { 改项目 } from "@/lib/project/db";
import { 读项目提成 } from "@/packs/finance/lib/commission-db";
import { 遮日志底价 } from "@/packs/finance/lib/base-price-log-mask";
import { 没算出来的提成 } from "@/packs/finance/lib/agent/commission-unfixed";
import type { 公式项id } from "@/packs/finance/lib/commission-formula";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 财务: 人, 销管: 人, 甲: 人, 乙: 人, 丙: 人, 丙管: 人;
let pid = "", 客户id = "", 费 = "", 密费 = "";
const 基 = 1_700_013_600_000, 时 = (分: number) => new Date(基 + 分 * 60_000);
const 比例键 = "entCommissionRatesByUser", 公式键 = "entCommissionFormulaByUser";
const 造人 = async (key: string, name: string, bizRole: string, managerId?: string, role = "SALES"): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 写 = async (key: string, v: unknown) => { await setSetting(key, v); invalidateSettingsCache(); };
const 项 = () => prisma.project.findUniqueOrThrow({ where: { id: pid } });
const 改项 = (data: Record<string, unknown>) => prisma.project.update({ where: { id: pid }, data });
const 行 = () => prisma.entCommission.findUniqueOrThrow({ where: { projectId: pid } });
const 固定数 = async () => (await 行()).fixedTotal;
const 确认 = async (分 = 1) => { const p = await 项(), c = await 行(); return 以(财务, () => 确认结算(财务, pid, { 结算金额: p.settleAmount!, 币种: p.settleCurrency!, 底价: c.basePrice }, 时(分))); };
const 卡 = async (u: 人) => { const p = await 项(); return (await 以(u, async () => 读项目提成(u, p, [乙.id], await 权限组织(), () => "", prisma)))!; };
/** 「-居间费」= 减；都按 10% */
const 选公式 = async (...们: string[]) => {
  await 写(比例键, { [甲.id]: { 口径: "公式" } });
  await 写(公式键, { [甲.id]: { 版本: 1, 行: [{ 比例: 10, 项们: 们.map((x) => (x.startsWith("-") ? { 项: x.slice(1) as 公式项id, 号: "-" } : { 项: x as 公式项id, 号: "+" })) }], 下限: null, 上限: null } });
};
const 补合同 = () => 以(甲, () => 改项目(甲, pid, { contractAmount: 100000, contractCurrency: "CNY" }));
const 填费 = (id: string, n: number | null, 币 = "CNY") => 以(管, () => 存项目费用值(管, pid, id, n, 币, 时(5)));
const 停用甲 = async () => { await prisma.user.update({ where: { id: 甲.id }, data: { active: false } }); invalidateSettingsCache(); 忘掉企业版范围(); };

const 原财务 = [...开票列表财务];
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(基) });
  await resetDb();
  invalidateSettingsCache(); 清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "director", undefined, "ADMIN");
  财务 = await 造人("fin", "测试财务", "admin");
  销管 = await 造人("mgr", "测试销管", "sales_mgr");
  丙管 = await 造人("mgr2", "测试丙管", "sales_mgr");
  甲 = await 造人("s1", "测试甲", "sales", 销管.id);
  乙 = await 造人("s2", "测试乙", "sales");
  丙 = await 造人("s3", "测试丙", "sales", 丙管.id);
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "", salesOwnerId: 甲.id } })).id;
  pid = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", brokerFee: 5000, otherFee: 0, settleAmount: 100000, settleCurrency: "CNY", settleStatus: "待确认" } })).id;
  await prisma.projectMember.create({ data: { projectId: pid, userId: 乙.id, inviteStatus: "JOINED" } });
  await prisma.entCommission.create({ data: { projectId: pid, basePrice: 70000, basePriceCurrency: "CNY", updatedById: 甲.id } });
  费 = (await prisma.entCustomFeeField.create({ data: { name: "编造运费", fillRoles: "[\"sales\"]" } })).id;
  密费 = (await prisma.entCustomFeeField.create({ data: { name: "编造密费", fillRoles: "[\"director\"]", viewRoles: "[\"director\"]" } })).id;
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("settle-pick", true);
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id);
  vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围();
});

describe("T-0833-1 开着「隐藏结算底价」、公式不用底价：负责人看得到的费用照样点名", () => {
  const 后 = async (u: 人) => (await 卡(u)).公式?.后;
  const X3 = async (u: 人) => (await 以(u, () => 没算出来的提成(u.id, [pid], {}, true)))?.项目[0]?.原因;
  const 摆 = async (...们: string[]) => { await 改项({ brokerFee: null, contractAmount: null }); await 选公式(...们); await 确认(); await 补合同(); await 写能力开关("settle-base-off", true); expect(await 固定数()).toBeNull(); };
  it("居间费、看得到的自定义费用点名；有没有看不到的那一项，话一字不差；提成卡和 X³ 同一句", async () => {
    await 摆("合同金额", "-居间费", `-费用:${费}`);
    const 只有看得到的 = await 后(甲);
    expect(只有看得到的).toMatch(/居间费、编造运费没填.*填 0/);
    expect(await X3(甲)).toBe(只有看得到的);
    await 选公式("合同金额", "-居间费", `-费用:${费}`, `-费用:${密费}`);
    expect(await 后(甲)).toBe(只有看得到的);
    expect(await X3(甲)).toBe(只有看得到的);
    const 全 = JSON.stringify(await 卡(甲));
    expect(全).not.toMatch(/编造密费|别的费用项|有费用项/);
    expect((await 卡(甲)).公式).not.toHaveProperty("算式");
    expect(await 后(财务), "财务照旧点名").toContain("居间费");
  });
  it("只缺看不到的那一项：还是那句找谁核对；组员、销售管理本来就只有这句", async () => {
    await 摆("合同金额", `-费用:${密费}`);
    expect([await 后(甲), await X3(甲)]).toEqual([公式没固定找谁话, 公式没固定找谁话]);
    await 选公式("合同金额", "-居间费");
    expect([await 后(乙), await 后(销管), await X3(销管)]).toEqual([公式没固定找谁话, 公式没固定找谁话, 公式没固定找谁话]);
  });
});

describe("T-0833-2 费用填 0 不比币种，非 0 照旧", () => {
  it("外币单：自定义费用、居间费填的是人民币 0 就当 0 算，当场固定；非 0 照旧说币种不同、不固定", async () => {
    await 改项({ settleCurrency: "USD", contractAmount: 100000, contractCurrency: "CNY", brokerFee: 0, settleStatus: "已确认", settleConfirmedAt: 时(0) });
    await 选公式("结算金额", `-费用:${费}`, "-居间费");
    expect(await 填费(费, 100)).toMatchObject({ ok: true });
    expect(await 固定数()).toBeNull();
    expect((await 卡(财务)).公式?.没数).toContain("「编造运费」是 CNY，结算是 USD，没混着算");
    expect(await 填费(费, 0)).toMatchObject({ ok: true });
    expect([await 固定数(), (await 行()).fixedCurrency]).toEqual([10000, "USD"]);
  });
  it("居间费非 0、币种不同：照旧不混着算", async () => {
    await 改项({ settleCurrency: "USD", contractAmount: 100000, contractCurrency: "CNY", brokerFee: 1, settleStatus: "已确认", settleConfirmedAt: 时(0) });
    await 选公式("结算金额", "-居间费");
    expect((await 卡(财务)).公式?.没数).toContain("「居间费」是 CNY，结算是 USD，没混着算");
    await 选公式("合同金额");
    await 改项({ contractAmount: 0 });
    expect((await 卡(财务)).公式?.没数, "合同金额不是费用，照旧比币种").toContain("「合同金额」是 CNY");
  });
  it("可开票金额：币种不同的 0 不算「有几项没减」，非 0 照旧数", () => {
    const 算 = (金额: number) => 可开票金额({ contractAmount: 100, contractCurrency: "USD", brokerFee: null, otherFee: null, invoiceAmountOverride: null, 自定义费用: [{ 字段Id: "f", 金额, 币种: "CNY" }] }, undefined, { 模式: "算法", 居间费: true, 其他费用: true, 字段Ids: new Set(["f"]) });
    expect([算(0), 算(5)]).toEqual([{ 值: 100, 手改: false }, { 值: 100, 手改: false, 币种不同: 1 }]);
  });
});

it("T-0833-4 公式用可开票金额：它要减的「勾选的自定义费用」空着就不自动固定，填 0 才固定", async () => {
  await 写(算法设置键, { 模式: "算法", 居间费: true, 其他费用: true, 勾的字段: [费] });
  await 选公式("可开票金额");
  await 确认(); await 补合同();
  expect([await 固定数(), (await 卡(管)).公式?.后]).toEqual([null, "编造运费没填，填上才自动固定提成，没有就填 0"]);
  expect(await 填费(费, 0)).toMatchObject({ ok: true });
  expect(await 固定数()).toBe(9500);
});

describe("T-0823 按结算金额提成的人停用后：保留自己的口径和比例", () => {
  const 结 = { 口径: "结算金额", 结算金额比例: 5, 底价比例: 3 };
  it("订单还在他名下：预估、确认固定都按他的 5%，不退回两段", async () => {
    await 写(比例键, { [甲.id]: 结 });
    await 停用甲();
    expect(await 卡(管)).toMatchObject({ 口径: "结算金额", 预估: null, 结算金额预估: { 合计: 5000 } });
    expect(await 确认()).toMatchObject({ ok: true, 固定了提成: true });
    expect(await 行()).toMatchObject({ fixedTotal: 5000, fixedMode: "结算金额", fixedRateAmount: 5, fixedRateBase: null });
  });
  it("没配比例的停用后照旧等配比例，不按两段固定", async () => {
    await 写(比例键, { [甲.id]: { 口径: "结算金额" } });
    await 停用甲();
    expect(await 确认()).toMatchObject({ ok: true, 固定了提成: false });
    expect(await 没固定的原因(prisma, await 项())).toBe(没固定原因.待配比例);
  });
  it("停用之前已固定的一分不动；「每人选」关着和从前一样按业务线两段", async () => {
    await 写(比例键, { [甲.id]: { 底价比例: 3 } });
    await 确认();
    const 前 = await 行();
    await 写(比例键, { [甲.id]: 结 });
    await 停用甲();
    await 卡(管);
    expect(await 行()).toEqual(前);
    await prisma.entCommission.updateMany({ data: { fixedAt: null, fixedTotal: null, fixedMode: null } });
    await 写能力开关("settle-pick", undefined);
    // 70,000 × 3% + 30,000 × 30%；停用的人自己配的 3% 照样算（T-1479 改旧口径，原来是 10400）
    expect(await 卡(管)).toMatchObject({ 口径: "底价", 预估: { 合计: 11100 } });
  });
  it("按公式的人停用后同样按自己的公式", async () => {
    await 选公式("结算金额");
    await 停用甲();
    expect(await 确认()).toMatchObject({ 固定了提成: true });
    expect(await 行()).toMatchObject({ fixedTotal: 10000, fixedMode: "公式" });
  });
});

describe("T-0830 客户合并的操作日志：看不到这单提成的人遮成「已隐藏」", () => {
  const 动 = "merge-request-done";
  let 丙单 = "";
  const 合并 = async () => {
    const 二 = (await prisma.customer.create({ data: { name: "编造客户，提成 已固定 42", phone: "", salesOwnerId: 丙.id } })).id;
    丙单 = (await prisma.project.create({ data: { name: "编造订单二", customerId: 二, ownerId: 丙.id, creatorId: 丙.id, phase: "订单", node: "生产备货" } })).id;
    await prisma.entProjectPayment.create({ data: { projectId: 丙单, paidAt: 时(0), currency: "CNY", amount: 640 } });
    await prisma.entCommission.create({ data: { projectId: 丙单, basePrice: 61234, basePriceCurrency: "CNY", fixedAt: 时(0), fixedTotal: 8765, fixedMode: "结算金额" } });
    await prisma.entCommission.update({ where: { projectId: pid }, data: { fixedAt: 时(0), fixedTotal: 4321, fixedMode: "结算金额" } });
    const 发 = await 以(甲, () => 发起合并申请(prisma, 客户id, 二, 甲, { 已核对: true, 现在: 时(1) }));
    if (!发.ok) throw new Error(发.error);
    expect(await 以(丙, () => 处理合并申请(prisma, 发.requestId, 丙, "同意", { 现在: 时(2) }))).toMatchObject({ ok: true, 状态: "已合并" });
  };
  const 看 = async (u: 人) => 以(u, async () => 遮日志底价(u, await 权限组织(), await defaultClient.auditLog.findMany({ where: { action: 动 }, orderBy: { id: "asc" } }))); // 不带限定取：带了限定，乙、丙们取到 0 行，断言会空过
  const 字 = (们: { summary: string; detail: string | null }[]) => 们.map((r) => `${r.summary}|${r.detail ?? ""}`).join("\n");
  it("逐单判：各人只看得到自己看得到的那一单，回款和名字照给；财务、总管理、系统管理员一字不差；库里不改", async () => {
    await 合并();
    const 库 = await prisma.auditLog.findMany({ where: { action: 动 }, orderBy: { id: "asc" } });
    expect(库).toHaveLength(2);
    expect(字(库)).toMatch(/8765/);
    for (const [u, 见, 不见] of [[甲, "4321", "8765"], [销管, "4321", "8765"], [乙, "4321", "8765"], [丙, "8765", "4321"], [丙管, "8765", "4321"]] as const) {
      const r = await 看(u), 全 = 字(r);
      expect(r, u.name).toHaveLength(2);
      expect(全, u.name).not.toContain(不见);
      for (const x of r) { expect(x.summary, u.name).toContain(`提成 已固定 ${见}`); expect(x.summary, u.name).toContain("提成 已固定 已隐藏"); expect(x.summary).toContain("回款 1 笔 CNY 640"); expect(x.summary).toContain("「编造客户，提成 已固定 42」"); }
    }
    expect(字(await 看(甲)), "别人那单的底价也不从比对用的键里漏出来").not.toContain("61234");
    for (const u of [财务, 管]) expect(await 看(u), u.name).toEqual(库);
    expect(await prisma.auditLog.findMany({ where: { action: 动 }, orderBy: { id: "asc" } })).toEqual(库);
  });
  it("老日志：明细坏了、没有明细、项目彻底删了的从严遮；「隐藏结算底价」开着也一样", async () => {
    await 合并();
    const 记 = await prisma.auditLog.findFirstOrThrow({ where: { action: 动 } });
    await prisma.auditLog.deleteMany({ where: { action: 动, id: { not: 记.id } } });
    for (const detail of [null, "{坏", "{}"]) {
      await prisma.auditLog.update({ where: { id: 记.id }, data: { detail } });
      const r = await 看(甲), s = 字(r);
      expect(r).toHaveLength(1);
      expect(s, String(detail)).not.toMatch(/4321|8765/);
      expect(s).toContain("CNY 640");
    }
    await prisma.auditLog.update({ where: { id: 记.id }, data: { detail: 记.detail } });
    await prisma.entCommission.deleteMany({ where: { projectId: 丙单 } }); await prisma.entProjectPayment.deleteMany({ where: { projectId: 丙单 } }); await defaultClient.project.delete({ where: { id: 丙单 } });
    for (const 开 of [undefined, true]) {
      await 写能力开关("settle-base-off", 开);
      const r = await 看(丙);
      expect(r, String(开)).toHaveLength(1);
      expect(字(r), String(开)).not.toMatch(/4321|8765/);
      expect((await 看(甲))[0].summary, "本人那单不误遮").toContain("已固定 4321");
    }
  });
});
