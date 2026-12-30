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
import { 确认结算 } from "@/packs/finance/lib/settle-write";
import { 补固定动作, 公式没固定找谁话 } from "@/lib/project/settle-words";
import { 建合同, 改合同, 作废合同 } from "@/lib/project/contracts-db";
import { 存项目费用值 } from "@/packs/finance/lib/fee-values";
import { 停启费用字段 } from "@/packs/finance/lib/fee-fields-admin";
import { 改可开票金额 } from "@/packs/finance/lib/invoice-adjust";
import { 改项目 } from "@/lib/project/db";
import { 带钩写, 查完再写 } from "@/lib/check-then-write";
import { 看全部 } from "@/lib/team-scope";
import { 读操作日志 } from "@/lib/enterprise/log-read";
import { 读项目提成, 存项目底价 } from "@/packs/finance/lib/commission-db";
import { 公式补齐补固定 } from "@/packs/finance/lib/commission-formula-autofix";
import { 遮日志底价 } from "@/packs/finance/lib/base-price-log-mask";
import type { 公式, 公式项id } from "@/packs/finance/lib/commission-formula";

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

describe("自动补固定没人核对：公式用到的费用还空着就先不固定（财务确认那一刻照旧按 0）", () => {
  const 卡 = async (u: 人) => { const p = await 项(); return 以(u, async () => 读项目提成(u, p, [乙.id], await 权限组织(), () => "", prisma)); };
  const 补合同 = () => 以(甲, () => 改项目(甲, pid, { contractAmount: 100000, contractCurrency: "CNY" }));
  const 填居间 = (n: number) => 以(甲, () => 改项目(甲, pid, { brokerFee: n }));
  const 都空 = () => 改项({ contractAmount: null, brokerFee: null, otherFee: 0 });
  it.each([["可开票金额里减的居间费", ["可开票金额"]], ["公式直接减的居间费", ["合同金额", "-居间费"]]])("%s：先合同后费用、先费用后合同，都是费用填了才固定；填 0 算填了", async (_名, 们) => {
    await 选公式(式([[10, ...们]]));
    for (const [先, 后, 应] of [[补合同, () => 填居间(5000), 9500], [() => 填居间(5000), 补合同, 9500], [补合同, () => 填居间(0), 10000]] as const) {
      await prisma.entCommission.updateMany({ data: { fixedAt: null, fixedTotal: null, fixedMode: null, fixedFormula: null } });
      await 都空(); await 改项({ settleStatus: "待确认", settleConfirmedAt: null });
      await 卡住();
      expect(await 先()).toMatchObject({ ok: true });
      expect(await 固定数(), "只补了一格").toBeNull();
      if (先 === 补合同) expect((await 卡(管))?.公式).toMatchObject({ 预估: { 合计: 10000 }, 后: "居间费没填，填上才自动固定提成，没有就填 0" });
      expect(await 后()).toMatchObject({ ok: true });
      expect(await 固定数()).toBe(应);
    }
  });
  it("公式没用到的费用空着不挡；自定义费用空着挡，看不到那一项的人不点名", async () => {
    await 都空(); await 选公式(式([[10, "合同金额"]]));
    await 卡住(); await 补合同();
    expect(await 固定数(), "没用到居间费").toBe(10000);

    await prisma.entCommission.updateMany({ data: { fixedAt: null, fixedTotal: null, fixedMode: null, fixedFormula: null } });
    await 都空(); await 改项({ settleStatus: "待确认", settleConfirmedAt: null });
    await 选公式(式([[10, "合同金额", `-费用:${密费}`]]), {}, 2);
    await 卡住(); await 补合同();
    expect(await 固定数()).toBeNull();
    expect((await 卡(管))?.公式?.后).toContain("编造密费没填");
    expect(JSON.stringify(await 卡(甲))).not.toContain("编造密费");
    expect((await 卡(甲))?.公式?.后, "不说有他看不到的费用（T-0836）").toBe(公式没固定找谁话);
    expect(await 以(管, () => 存项目费用值(管, pid, 密费, 0, "CNY", 时(5)))).toMatchObject({ ok: true, 变了: true });
    expect(await 固定数()).toBe(10000);
  });
  it("可开票金额还减「其他费用」时，它空着也挡，填上就固定；手改过可开票金额的不看这几项", async () => {
    await 都空(); await 改项({ brokerFee: 5000, otherFee: null }); await 选公式(式([[10, "可开票金额"]]));
    await 卡住(); await 补合同();
    expect([await 固定数(), (await 卡(管))?.公式?.后]).toEqual([null, "其他费用没填，填上才自动固定提成，没有就填 0"]);
    expect(await 以(甲, () => 改项目(甲, pid, { otherFee: 1000 }))).toMatchObject({ ok: true });
    expect(await 固定数()).toBe(9400);

    await prisma.entCommission.updateMany({ data: { fixedAt: null, fixedTotal: null, fixedMode: null, fixedFormula: null } });
    await 改项({ contractAmount: null, brokerFee: null, otherFee: null });
    expect(await 以(财务, () => 改可开票金额(财务, pid, 50000, "编造原因", 时(6)))).toMatchObject({ ok: true });
    expect(await 固定数()).toBe(5000);
  });
  it("确认后才补底价：费用空着一样先不固定；财务直接确认时费用空着照旧按 0 固定", async () => {
    await 改项({ brokerFee: null }); await prisma.entCommission.updateMany({ data: { basePrice: null } });
    await 选公式(底加溢()); await 卡住();
    expect(await 以(甲, () => 存项目底价(甲, pid, 70000, 时(4)))).toMatchObject({ ok: true, 固定了: false });
    expect(await 固定数()).toBeNull();
    await 填居间(5000);
    expect(await 固定数()).toBe(8900);

    await prisma.entCommission.updateMany({ data: { fixedAt: null, fixedTotal: null, fixedMode: null, fixedFormula: null } });
    await 改项({ brokerFee: null, settleStatus: "待确认", settleConfirmedAt: null });
    expect(await 确认(9)).toMatchObject({ ok: true, 固定了提成: true });
    expect(await 固定数()).toBe(10400);
  });
});

describe("操作日志：看不到这单提成的人，不显示提成金额", () => {
  it("组员改费用触发补固定：组员的上级看不到金额，负责人的上级、财务照看；别的带提成金额的日志一样", async () => {
    const 乙管 = await 造人("mgr2", "测试乙管", "SALES", "sales_mgr");
    await prisma.entMember.update({ where: { userId: 乙.id }, data: { managerId: 乙管.id } });
    忘掉企业版范围();
    await 改项({ contractAmount: null }); await 选公式(式([[10, "合同金额"]])); await 卡住();
    expect(await 以(乙, async () => 看全部(() => 查完再写(async (tx) => { await tx.project.update({ where: { id: pid }, data: { contractAmount: 91230 } }); return 公式补齐补固定(tx, 乙, pid, "改费用", 时(5)); })))).toHaveLength(1);
    const 另记 = (action: string, entity: string, summary: string, detail: unknown) => prisma.auditLog.create({ data: { userId: 乙.id, userName: 乙.name, action, entity, entityId: pid, at: 时(6), summary, detail: JSON.stringify(detail) } });
    await 另记("clear-commission", "Project", "清掉 1 条已固定提成，合计 9,123 CNY：项目「编造订单一」从「订单」改到「商机」", { 清掉金额合计: 9123 });
    await 另记("update", "EntCommission", "项目「编造订单一」更正实际提成：9,123 → 9,123，原因：编造", { 实际提成: { 前: 9123, 后: 9123 } });
    const 看 = async (u: 人) => (await 以(u, () => 读操作日志({ 全部: false, 人们: [乙.id, u.id] }, u))).filter((r) => r.userId === 乙.id);
    for (const 开 of [undefined, true]) {
      await 写能力开关("settle-base-off", 开);
      const 他 = await 看(乙管);
      expect(他).toHaveLength(3);
      expect(JSON.stringify(他)).not.toMatch(/9,?123(?!\d)|91,?230/);
      expect(他.map((r) => r.summary).join()).toContain("项目「编造订单一」按公式的提成已固定：已隐藏");
      const 原 = await prisma.auditLog.findMany({ where: { userId: 乙.id } });
      for (const u of [销管, 甲, 财务]) expect((await 以(u, async () => 遮日志底价(u, await 权限组织(), 原))).map((r) => r.summary).join(), u.name).toMatch(/已固定：9123 CNY/);
    }
  });
});
