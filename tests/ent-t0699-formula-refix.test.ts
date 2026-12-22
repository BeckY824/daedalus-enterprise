/**
 * T-0699：按公式提成、结算已确认却没固定的单，缺的那一格补齐时自动固定（commission-formula-autofix.ts）。
 * 数据都是编的；时间用注入的固定时钟（基 + 分钟）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 确认结算 } from "@/lib/project/settle-write";
import { 补固定动作 } from "@/lib/project/settle-words";
import { 建合同, 改合同, 作废合同 } from "@/lib/project/contracts-db";
import { 存项目费用值 } from "@/lib/project/fee-values";
import { 停启费用字段 } from "@/lib/project/fee-fields-admin";
import { 改可开票金额 } from "@/lib/project/invoice-adjust";
import { 改项目 } from "@/lib/project/db";
import { 带钩写 } from "@/lib/check-then-write";
import { 遮日志底价 } from "@/lib/project/base-price-log-mask";
import type { 公式, 公式项id } from "@/lib/project/commission-formula";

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
const 确认 = async (分 = 1) => { const p = await 项(), c = await prisma.entCommission.findUnique({ where: { projectId: pid } }); return 以(财务, () => 确认结算(财务, pid, { 结算金额: p.settleAmount!, 币种: p.settleCurrency!, 底价: c?.basePrice ?? null }, 时(分))); };

type 简 = [比例: number, ...项们: string[]];
/** 「-居间费」= 减；不带号 = 加 */
const 式 = (行们: 简[], 下限: number | null = null, 上限: number | null = null): 公式 => ({
  行: 行们.map(([比例, ...们]) => ({ 比例, 项们: 们.map((x) => (x.startsWith("-") ? { 项: x.slice(1) as 公式项id, 号: "-" as const } : { 项: x as 公式项id, 号: "+" as const })) })), 下限, 上限,
});
const 底加溢 = () => 式([[2, "底价"], [30, "结算金额", "-底价", "-居间费"]]);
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

const 补痕 = async () => (await prisma.auditLog.findMany({ where: { action: 补固定动作 } })).map((x) => ({ 单: x.entityId, 谁: x.userId, 句: x.summary, 触发: JSON.parse(x.detail!).触发 }));
const 固定数 = async (id = pid) => (await prisma.entCommission.findUnique({ where: { projectId: id } }))?.fixedTotal ?? null;
/** 确认的那一刻缺一格，没固定 */
const 卡住 = async () => { expect(await 确认()).toMatchObject({ ok: true, 固定了提成: false }); expect(await 固定数()).toBeNull(); };

describe("缺的那一格补齐：同一事务里自动固定，留痕写哪次改动触发的", () => {
  it("项目上补合同金额（销售本人，没有结算权限）；留痕只有合计，不带底价和各项的值", async () => {
    await 改项({ contractAmount: null });
    await 选公式(式([[10, "合同金额", "-底价"]]));
    await 卡住();
    expect(await 以(甲, () => 改项目(甲, pid, { remark: "编造备注" }))).toMatchObject({ ok: true });
    expect(await 固定数(), "没补那一格").toBeNull();
    expect(await 以(甲, () => 改项目(甲, pid, { contractAmount: 90000, contractCurrency: "CNY" }))).toMatchObject({ ok: true });
    expect(await 固定数()).toBe(2000);
    expect(await 补痕()).toEqual([{ 单: pid, 谁: 甲.id, 句: "系统补固定（改项目金额触发）：项目「编造订单一」按公式的提成已固定：2000 CNY", 触发: "改项目金额" }]);
    await 写能力开关("settle-base-off", true);
    const 志 = await prisma.auditLog.findMany({ where: { action: 补固定动作 } });
    expect(JSON.stringify(await 以(销管, async () => 遮日志底价(销管, await 权限组织(), 志)))).not.toMatch(/70000|90000/);
    expect(JSON.stringify(志)).not.toMatch(/70000|90000|底价/);
  });
  it("多份合同：录一份就固定；币种不对的改对、作废掉都算补齐", async () => {
    await 写能力开关("multi-contract", true);
    await 改项({ contractAmount: null });
    await 选公式(式([[10, "合同金额"]]));
    await 卡住();
    expect(await 以(财务, () => 建合同(财务, pid, { kind: "主合同", amount: 80000, currency: "CNY" }))).toMatchObject({ ok: true });
    expect([await 固定数(), (await 补痕())[0].触发]).toEqual([8000, "录合同"]);
    for (const [做, 触发, 应] of [["改", "改合同", 9000], ["作废", "作废合同", 8000]] as const) {
      await prisma.entCommission.updateMany({ data: { fixedAt: null, fixedTotal: null, fixedMode: null, fixedFormula: null } });
      await prisma.auditLog.deleteMany({ where: { action: 补固定动作 } });
      const 外 = (await prisma.entProjectContract.create({ data: { projectId: pid, kind: "补充协议", amount: 10000, currency: "USD", createdAt: 时(做 === "改" ? 1 : 2) } })).id;
      const 主 = await prisma.entProjectContract.findFirstOrThrow({ where: { kind: "主合同" } });
      expect(await 以(财务, () => 改合同(财务, 主.id, { kind: "主合同", amount: 80000, currency: "CNY", contractNo: "编造号" }))).toMatchObject({ ok: true });
      expect(await 固定数(), "还有别的币种，照旧不固定").toBeNull();
      if (做 === "改") { expect(await 以(甲, () => 改合同(甲, 外, { kind: "补充协议", amount: 10000, currency: "CNY" }))).toMatchObject({ ok: true }); }
      else expect(await 以(甲, () => 作废合同(甲, 外))).toMatchObject({ ok: true });
      expect([await 固定数(), (await 补痕())[0].触发]).toEqual([应, 触发]);
      await prisma.entProjectContract.delete({ where: { id: 外 } });
    }
    await 写能力开关("multi-contract", undefined);
  });
  it("费用币种改对、可开票金额手改、停用的费用项又启用", async () => {
    await prisma.entProjectFeeValue.create({ data: { fieldId: 费, projectId: pid, amount: 10, currency: "USD" } });
    await 选公式(式([[10, "结算金额", `-费用:${费}`]]));
    await 卡住();
    expect(await 以(甲, () => 存项目费用值(甲, pid, 费, 1000, "CNY", 时(5)))).toMatchObject({ ok: true, 变了: true });
    expect([await 固定数(), (await 补痕())[0].触发, (await 行()).fixedAt]).toEqual([9900, "改费用", 时(5)]);

    const 重来 = async () => { await prisma.entCommission.updateMany({ data: { fixedAt: null, fixedTotal: null, fixedMode: null, fixedFormula: null } }); await prisma.auditLog.deleteMany({ where: { action: 补固定动作 } }); };
    await 重来(); await 改项({ contractAmount: null }); await 选公式(式([[10, "可开票金额"]]), {}, 2);
    expect(await 以(财务, () => 改可开票金额(财务, pid, 50000, "编造原因", 时(6)))).toMatchObject({ ok: true, 变了: true });
    expect([await 固定数(), (await 补痕())[0].触发]).toEqual([5000, "改可开票金额"]);

    await 重来(); await 选公式(式([[10, "结算金额", `-费用:${费}`]]), {}, 3);
    expect(await 以(管, () => 停启费用字段(管, 费, false, 时(7)))).toMatchObject({ ok: true });
    expect(await 固定数()).toBeNull();
    expect(await 以(管, () => 停启费用字段(管, 费, true, 时(8)))).toMatchObject({ ok: true });
    expect([await 固定数(), (await 补痕())[0].触发]).toEqual([9900, "启用费用项"]);
  });
});

describe("不该动的一分不动", () => {
  it("已固定的（含更正过的）：再改费用、合同金额，库里那行一个字不变、不多留痕", async () => {
    await 选公式(底加溢()); await 确认();
    await prisma.entCommission.update({ where: { projectId: pid }, data: { fixedTotal: 8000 } });
    const 前 = await 行();
    await 以(甲, () => 改项目(甲, pid, { contractAmount: 1, brokerFee: 2 }));
    await 以(甲, () => 存项目费用值(甲, pid, 费, 3, "CNY", 时(5)));
    expect(await 行()).toEqual(前);
    expect(await 补痕()).toEqual([]);
  });
  it.each([["两段算法", {}], ["结算金额", { 口径: "结算金额", 结算金额比例: 5 }]])("没按公式提成的人（%s）：补合同金额不触发", async (_名, 比) => {
    await 改项({ contractAmount: null, settleStatus: "已确认", settleConfirmedAt: 时(0) });
    await 写(比例键, { [甲.id]: 比 }); await 写(公式键, { [甲.id]: { 版本: 1, ...底加溢() } });
    await 以(甲, () => 改项目(甲, pid, { contractAmount: 90000, contractCurrency: "CNY" }));
    expect([await 固定数(), await 补痕()]).toEqual([null, []]);
  });
  it("结算没确认、「每人选」关着、还缺别的：都不固定", async () => {
    await 改项({ contractAmount: null });
    await 选公式(式([[10, "合同金额", "-底价"]]));
    const 补合同 = (n: number) => 以(甲, () => 改项目(甲, pid, { contractAmount: n, contractCurrency: "CNY" }));
    await 补合同(90000);
    expect(await 固定数(), "没确认").toBeNull();
    await 改项({ settleStatus: "已确认", settleConfirmedAt: 时(0) });
    await prisma.entCommission.updateMany({ data: { basePrice: null } });
    await 补合同(90001);
    expect(await 固定数(), "没底价").toBeNull();
    await prisma.entCommission.updateMany({ data: { basePrice: 70000 } });
    await 写能力开关("settle-pick", undefined);
    await 补合同(90002);
    expect([await 固定数(), await 补痕()], "开关关着").toEqual([null, []]);
  });
  it("核对表导入的一步里不触发：一单分几步写，不在半新半旧的时候固定", async () => {
    await 改项({ contractAmount: null });
    await 选公式(式([[10, "合同金额"]]));
    await 卡住();
    await 带钩写({ 前: async () => null, 后: async () => {} }, () => 以(甲, () => 改项目(甲, pid, { contractAmount: 90000, contractCurrency: "CNY" })));
    expect(await 固定数()).toBeNull();
  });
  it("两个人同时补（一个填合同金额、一个填费用）：只固定一次、只留一条", async () => {
    await 改项({ contractAmount: null });
    await 选公式(式([[10, "合同金额"]]));
    await 卡住();
    // 身份是进程内一份：先各自登好再一起跑
    const r = await Promise.all([以谁的身份(甲.id, () => 改项目(甲, pid, { contractAmount: 90000, contractCurrency: "CNY" })), 以谁的身份(财务.id, () => 改可开票金额(财务, pid, 1, "编造原因", 时(5)))]);
    expect(r.map((x) => x.ok)).toEqual([true, true]);
    expect([await 固定数(), (await 补痕()).length]).toEqual([9000, 1]);
  });
});
