/** T-1397：不改钱的补充协议录 0 元。数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { 合计合同, 规整合同 } from "@/lib/project/contracts";
import { 改合同, 建合同 } from "@/lib/project/contracts-db";
import { 应收of } from "@/lib/project/finance-board/money";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 发起变更, 撤回变更, 审变更, 传签好件, 先撤结算话, 丢单话, 没开话, 已有在走话, 不能审自己话, 不能审话, 被抢话, 没签完话 } from "@/lib/project/finance-board/contract-change-db";

import { GET as 列 } from "@/app/api/attachments/route";
import { GET as 取, DELETE as 删 } from "@/app/api/attachments/[id]/route";
import { 项目附件入口 } from "@/app/api/attachments/access";
import { 改项目 } from "@/lib/enterprise-import/project-target";
import { 读财务待办 } from "@/lib/project/finance-board/board-todo";
import { 填结算, 确认结算, 撤销确认结算 } from "@/lib/project/settle-write";
import { 退多收 } from "@/lib/project/finance-board/stage-view-db";
import { 读合同变更卡 } from "@/lib/project/finance-board/contract-change-read";
import { 读组织 } from "@/lib/enterprise/org";
import { 读应收 } from "@/lib/project/finance-board/stage-receivable";
import { 订单额分 } from "@/lib/project/finance-board/cancel-db";
import { 读开票卡 } from "@/lib/project/finance-board/invoice-ask-db";
import { 取公式取值 } from "@/lib/project/commission-formula-calc";
import { businessDayjs } from "@/lib/business-clock";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 财务: 人, 旁人: 人, 项目id = "";
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); await 写能力开关(能力表.多合同, true); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
const 件 = { name: "signed.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3]) };
const 发起 = (u: 人, amount: number) => 以(u, () => 发起变更(u, 项目id, { kind: "改金额", amount, currency: "CNY", reason: "客户加量" }));
const 现额 = async () => (await prisma.entProjectContract.findMany({ where: { projectId: 项目id, status: "生效" } })).map((c) => c.amount);
const 成 = <T extends { ok: boolean }>(r: T) => { expect(r).toMatchObject({ ok: true }); return r as T & { ok: true; id: string; status: string }; };
let 合同id = "";
const 改 = (u: 人, amount: number) => 以(u, () => 发起变更(u, 项目id, { kind: "改金额", contractId: 合同id, amount, currency: "CNY", reason: "客户加量" }));

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin"); 旁人 = await 造人("s2", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id]);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", contractAmount: 100, contractCurrency: "CNY" } })).id;
  合同id = (await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 100, currency: "CNY" } })).id;
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 补 = (amount: number | undefined, currency = "CNY") => 以(销售, () => 发起变更(销售, 项目id, { kind: "补充协议", amount, currency, reason: "改交期" }));
const 同意 = (id: string, ok = true) => 以(财务, () => 审变更(财务, id, { 同意: ok, 原因: "编造原因", 看到的: "待审" }));
const 传 = (id: string, amount = 0, currency = "CNY") => 以(销售, () => 传签好件(销售, id, { amount, currency, 文件: 件 }));
const 行们 = () => prisma.entProjectContract.findMany({ where: { projectId: 项目id, status: "生效" } });
const 合计 = async () => 合计合同(await 行们(), {}).分币种;

const 现在 = () => businessDayjs().toDate();
describe("0 元补充协议", () => {
  it("填 0 能发起 → 财务同意 → 传件生效；合计、收齐记号不动，多一行 0 元", async () => {
    const at = 现在();
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, actualSettledById: 财务.id, actualSettledAt: at } });
    const r = 成(await 补(0));
    成(await 同意(r.id));
    expect(await 行们()).toHaveLength(1);
    expect(成(await 传(r.id)).status).toBe("已生效");
    expect((await 行们()).map((c) => c.amount).sort()).toEqual([0, 100]);
    expect(await 合计()).toEqual([{ 币种: "CNY", 数: 100 }]);
    expect((await prisma.entProjectFinance.findUnique({ where: { projectId: 项目id } }))?.actualSettledAt).toEqual(at);
  });
  it("金额空着照旧要填；改金额改成 0、主合同 0 照旧拒", async () => {
    expect(await 补(undefined)).toMatchObject({ ok: false, error: "合同金额要填" });
    expect(await 改(销售, 0)).toMatchObject({ ok: false, error: "合同金额要填，不能是 0" });
    expect(规整合同({ kind: "主合同", amount: 0, currency: "CNY" })).toHaveProperty("error");
    expect(await prisma.entContractChange.count()).toBe(0);
  });
  it("直接改合同：有钱的改不成 0；0 元补充协议能直接录、能改合同号", async () => {
    await 开(false);
    expect(await 以(销售, () => 改合同(销售, 合同id, { kind: "补充协议", amount: 0, currency: "CNY" }))).toMatchObject({ ok: false, error: "合同金额要填，不能是 0" });
    const c = 成(await 以(销售, () => 建合同(销售, 项目id, { kind: "补充协议", amount: -0, currency: "CNY" })));
    成(await 以(销售, () => 改合同(销售, c.id, { kind: "补充协议", amount: 0, currency: "CNY", contractNo: "B-1" })));
  });
  it("币种和主合同不同：能录，不算混币，合计和应收不多出一个币种", async () => {
    const r = 成(await 补(0, "USD"));
    成(await 同意(r.id));
    expect(成(await 传(r.id, 0, "USD")).status).toBe("已生效");
    expect(await 合计()).toEqual([{ 币种: "CNY", 数: 100 }]);
    expect(应收of({ 合同们: (await 行们()).map((c) => ({ 币种: c.currency, 金额分: c.amount * 100 })) }).行们).toEqual([{ 币种: "CNY", 分: 10000 }]);
  });
  it("财务拒绝、撤回、作废：和别的补充协议一样", async () => {
    const a = 成(await 补(0));
    expect(成(await 同意(a.id, false)).status).toBe("已拒绝");
    const b = 成(await 补(0));
    expect(成(await 以(销售, () => 撤回变更(销售, b.id, "待审"))).status).toBe("已撤回");
    const c = 成(await 补(0));
    成(await 同意(c.id));
    成(await 传(c.id));
    const 零 = (await 行们()).find((x) => x.amount === 0)!;
    const d = 成(await 以(销售, () => 发起变更(销售, 项目id, { kind: "作废", contractId: 零.id, reason: "签错了" })));
    成(await 同意(d.id));
    expect(成(await 传(d.id)).status).toBe("已生效");
    expect(await 行们()).toHaveLength(1);
  });
  it("已开票超额、已收款、提成已固定：能录，不发提醒，数不动", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { invoicedAmount: 500 } });
    await prisma.entCommission.create({ data: { projectId: 项目id, fixedAt: 现在() } });
    const r = 成(await 补(0));
    expect((r as unknown as { 提示: string[] }).提示).toEqual([]);
    成(await 同意(r.id));
    expect((成(await 传(r.id)) as unknown as { 提示: string[] }).提示).toEqual([]);
  });
  it("等审时又改金额：照现有做法两张都能走；同一张两次同意只成一次", async () => {
    const r = 成(await 补(0));
    成(await 改(销售, 120));
    成(await 同意(r.id));
    expect((await 同意(r.id)).ok).toBe(false);
  });
  it("丢单、公海照现有做法拦；看不到项目的人发起不了", async () => {
    expect((await 以(旁人, () => 发起变更(旁人, 项目id, { kind: "补充协议", amount: 0, currency: "CNY", reason: "改交期" }))).ok).toBe(false);
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: 现在() } });
    expect((await 补(0)).ok).toBe(false);
    await prisma.project.update({ where: { id: 项目id }, data: { pooledAt: null, result: "丢单" } });
    expect((await 补(0)).ok).toBe(false);
  });
  const 加零 = async (币 = "CNY") => { const r = 成(await 补(0, 币)); 成(await 同意(r.id)); 成(await 传(r.id, 0, 币)); };
  const 办作废 = async (id: string) => { const d = 成(await 以(销售, () => 发起变更(销售, 项目id, { kind: "作废", contractId: id, reason: "重签" }))); 成(await 同意(d.id)); 成(await 传(d.id)); };
  const 段 = async () => (await prisma.entPaymentStage.findMany({ where: { projectId: 项目id, voidedAt: null }, orderBy: { sort: "asc" } })).map((x) => [x.name, x.percent, x.amount]);
  const 快照 = async () => {
    const p = (await prisma.project.findUniqueOrThrow({ where: { id: 项目id } }))!;
    return {
      应收: await prisma.$transaction(async (tx) => 读应收(tx, 项目id)),
      订单额: await prisma.$transaction(async (tx) => [await 订单额分(tx, p, "CNY"), await 订单额分(tx, p, "USD")]),
      开票卡: await 以(销售, () => 读开票卡(销售, 项目id)),
      提成取值: await 取公式取值(prisma, null, { id: 项目id, phase: "订单", 成交: { 数: 100, 币种: "CNY" }, 底价行: null } as unknown as Parameters<typeof 取公式取值>[2]),
    };
  };

  it("这一单还没有合同行：直接录 0 元补充协议被拒，合计不变，主合同照样能录", async () => {
    await 开(false);
    for (const 格 of [100, 0, null]) {
      await prisma.entProjectContract.deleteMany({});
      await prisma.project.update({ where: { id: 项目id }, data: { contractAmount: 格 } });
      expect(await 以(销售, () => 建合同(销售, 项目id, { kind: "补充协议", amount: 0, currency: "CNY" }))).toMatchObject({ ok: false, error: "先录主合同，再录补充协议" });
      expect(await 行们()).toHaveLength(0);
      expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).contractAmount).toBe(格);
      成(await 以(销售, () => 建合同(销售, 项目id, { kind: "主合同", amount: 100, currency: "CNY" })));
    }
  });
  it.each(["CNY", "USD"])("主合同作废只剩 0 元（%s）：填了底价也能作废，付款阶段不动，重签后照旧", async (币) => {
    for (const [sort, name, a] of [[1, "定金", 30], [2, "尾款", 70]] as const) await prisma.entPaymentStage.create({ data: { projectId: 项目id, sort, name, percent: a, amount: a, baseAmount: a, currency: "CNY" } });
    await prisma.entProjectFinance.create({ data: { projectId: 项目id, suggestedPrice: 90, suggestedCurrency: "CNY", priceAt: 现在() } });
    await 加零(币);
    const 原 = await 段();
    await 办作废(合同id);
    expect(await 段()).toEqual(原);
    const 应 = await prisma.$transaction(async (tx) => 读应收(tx, 项目id));
    expect(应).toMatchObject({ 合同全废: true, 原币们: ["CNY"] });
    const n = 成(await 补(100));
    成(await 同意(n.id));
    成(await 传(n.id, 100));
    expect(await 段()).toEqual(原);
  });
  it.each(["CNY", "USD"])("有开票和到账的单加 0 元（%s）：应收、欠款、可开票、提成、取消订单额、开票卡一分不差", async (币) => {
    await prisma.entProjectInvoice.create({ data: { projectId: 项目id, amount: 40, currency: "CNY", invoiceDate: 现在(), createdById: 财务.id } });
    await prisma.entProjectPayment.create({ data: { projectId: 项目id, amount: 30, currency: "CNY", paidAt: 现在(), confirmedAt: 现在(), confirmedById: 财务.id } });
    const 前 = await 快照();
    expect(前.开票卡).not.toBeNull();
    expect(前.订单额).toEqual([10000, null]);
    await 加零(币);
    expect(await 快照()).toEqual(前);
  });
});
