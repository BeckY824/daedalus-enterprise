/**
 * T-1077 财务待办右侧对照原件：到账 / 退款 / 合同三类各取对的段和附件；别人直接调被拒；办过的回「已经处理」；开关关着回空。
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
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { 读财务待办 } from "@/packs/finance/lib/board/board-todo";
import { 读待办详情Action } from "@/packs/finance/ui/invoicing/board/todo-detail-actions";
import { POST as 传 } from "@/app/api/attachments/route";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 项目id: string;
const T0 = new Date(1_900_000_000_000);
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 开 = async (板块: boolean) => {
  for (const k of ["finance-mgmt", "invoice-by-amount", "finance-proof", "multi-contract"] as const) await 写能力开关(k, true);
  await 写能力开关("finance-board", 板块); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
};
const 读 = async (u: 人, 类: "到账" | "退款" | "合同", id: string) => {
  mocks.user = { ...u };
  try { return await 以谁的身份(u.id, () => 读待办详情Action(类, id)); } finally { mocks.user = null; }
};
const 段 = (sort: number, name: string, amount: number) => prisma.entPaymentStage.create({ data: { projectId: 项目id, sort, name, amount, currency: "CNY", triggerEvent: "签约", beforeShip: false, source: "手填" } });
const 回款 = (amount: number, 补: Record<string, unknown> = {}) => prisma.entProjectPayment.create({ data: { projectId: 项目id, amount, currency: "CNY", paidAt: T0, createdAt: T0, userId: 销售.id, ...补 } });
const 附件 = (name: string, 补: Record<string, unknown>) => prisma.attachment.create({ data: { name, mime: "image/png", size: 1, sha256: name, ...补 } });

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); mocks.user = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await 开(true);
  const c = await prisma.customer.create({ data: { name: "编造客户甲", phone: "13800000001", salesOwnerId: 销售.id } });
  项目id = (await prisma.project.create({ data: { name: "编造项目甲", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 10000, currency: "CNY", contractAmount: 10000, contractCurrency: "CNY" } })).id;
});

/** 项目页「项目附件」那条路：原始字节发给附件接口，分类跟在地址上 */
const 上传 = async (name: string, tag: string, 第几个: number) => {
  mocks.user = { ...销售 };
  const q = new URLSearchParams({ projectId: 项目id, name, tag });
  const res = await 以谁的身份(销售.id, () => 传(new Request(`http://x/api/attachments?${q}`, { method: "POST", headers: { "content-type": "application/pdf" }, body: `%PDF-1.4 ${name}` })));
  mocks.user = null;
  expect(res.status).toBe(200);
  await prisma.attachment.updateMany({ where: { projectId: 项目id, name }, data: { createdAt: new Date(T0.getTime() + 第几个 * 86_400_000) } });
};
const 变更 = async (补: Record<string, unknown> = {}) => {
  const k = await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 10000, currency: "CNY" } });
  return prisma.entContractChange.create({ data: { projectId: 项目id, contractId: k.id, kind: "改金额", oldAmount: 10000, oldCurrency: "CNY", newAmount: 9000, newCurrency: "CNY", reason: "编造原因", byUserId: 销售.id, ...补 } });
};

describe("财务待办详情", () => {
  it("合同：项目页平常传的合同件看得到，新的在前、带传的日期；别的分类不带", async () => {
    await 上传("合同一.pdf", "合同", 0);
    await 上传("补充.pdf", "合同", 1);
    await 上传("方案.pdf", "方案", 2);
    const c = await 变更();
    const r = await 读(财务, "合同", c.id);
    if (!r?.ok) throw new Error("x");
    expect(r.原件叫).toBe("项目里的合同附件");
    expect(r.原件.map((a) => a.name)).toEqual(["补充.pdf", "合同一.pdf"]);
    expect(r.原件[1].注).toBe(`${北京日(T0)} 传`);
    expect(r.现).toEqual({ 金额: 9000, 币种: "CNY", 看到的: "待审" });
  });

  it("待重审：签回件新的在前、写第几版，现在的数是签回金额", async () => {
    const c = await 变更({ status: "待重审", signedAmount: 8800, signedCurrency: "CNY" });
    await 附件("签回一.pdf", { projectId: 项目id, contractChangeId: c.id, contractVersion: 1, createdAt: T0 });
    await 附件("签回二.pdf", { projectId: 项目id, contractChangeId: c.id, contractVersion: 2, createdAt: new Date(T0.getTime() + 1000) });
    const r = await 读(财务, "合同", c.id);
    if (!r?.ok) throw new Error("x");
    expect(r.原件.map((a) => [a.name, a.注])).toEqual([["签回二.pdf", "第 2 版"], ["签回一.pdf", "第 1 版"]]);
    expect(r.现).toEqual({ 金额: 8800, 币种: "CNY", 看到的: "待重审" });
  });

  it("销售读不到待办", async () => {
    expect(await 以谁的身份(销售.id, () => 读财务待办(销售 as never, T0))).toBeNull();
  });

  it("到账跨两段：两段都列出、各冲多少；超出各段的部分单写", async () => {
    await 段(1, "首款", 3000); await 段(2, "尾款", 7000);
    const p = await 回款(5000);
    const r = await 读(财务, "到账", p.id);
    expect(r).toMatchObject({ ok: true, 多出: null, 现: { 金额: 5000, 币种: "CNY" }, 段: [{ 段: "首款", 还差: 3000, 本笔: 3000 }, { 段: "尾款", 还差: 7000, 本笔: 2000 }] });
    const 大 = await 回款(12000);
    expect(await 读(财务, "到账", 大.id)).toMatchObject({ ok: true, 多出: 2000, 段: [{ 本笔: 3000 }, { 本笔: 7000 }] });
  });

  it("到账：取第一段没收齐的，应收已收还差照冲抵；只带没退回的凭证；流水号重号提示", async () => {
    await 段(1, "首款", 3000); const 二 = await 段(2, "尾款", 7000);
    await 回款(4000, { confirmedAt: T0, confirmedById: 财务.id });
    await 回款(100, { receiptNo: "BZ-1", confirmedAt: T0 });
    const p = await 回款(5000, { receiptNo: "BZ-1", payerName: "编造付款方" });
    await 附件("回单.png", { paymentId: p.id });
    await 附件("退回的.png", { paymentId: p.id, returnedAt: T0 });
    const r = await 读(财务, "到账", p.id);
    expect(r).toMatchObject({ ok: true, 付款方: "编造付款方", 流水号: "BZ-1", 原件: [{ name: "回单.png" }] });
    if (!r?.ok) throw new Error("x");
    expect(r.原件).toHaveLength(1);
    expect(r.重号).toContain("用过");
    expect(二.id).toBeTruthy();
    expect(r.段).toEqual([{ 段: "尾款", 币种: "CNY", 应收: 7000, 已收: 1100, 还差: 5900 }]);
    expect(await 读(管, "到账", p.id)).toMatchObject({ ok: true });
  });

  it("到账异币种：请核，不折算", async () => {
    await 段(1, "首款", 3000);
    const p = await 回款(100, { currency: "USD" });
    expect(await 读(财务, "到账", p.id)).toMatchObject({ ok: true, 段: [{ 应收: null, 已收: null, 还差: null, 币种: "USD" }] });
  });

  it("退款：取这笔到账冲到的段和它的凭证", async () => {
    await 段(1, "首款", 3000); await 段(2, "尾款", 7000);
    const p = await 回款(3000, { confirmedAt: T0, confirmedById: 财务.id });
    await 附件("回单.png", { paymentId: p.id });
    const f = await prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId: p.id, amount: 100, currency: "CNY", byUserId: 销售.id } });
    expect(await 读(财务, "退款", f.id)).toMatchObject({ ok: true, 段: [{ 段: "首款", 应收: 3000, 已收: 3000, 还差: 0 }], 原件: [{ name: "回单.png" }] });
  });

  it("合同：改到比已收的少，审之前就写多收多少；改多了不写（T-1569）", async () => {
    const k = await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 10000, currency: "CNY" } });
    await 回款(3000, { confirmedAt: T0, confirmedById: 财务.id });
    const 变 = (newAmount: number) => prisma.entContractChange.create({ data: { projectId: 项目id, contractId: k.id, kind: "改金额", oldAmount: 10000, oldCurrency: "CNY", newAmount, newCurrency: "CNY", reason: "编造原因", byUserId: 销售.id } });
    const 甲 = await 变(2000), 少 = await 读(财务, "合同", 甲.id);
    await prisma.entContractChange.delete({ where: { id: 甲.id } }); // 一份合同同时只能有一条在办的变更
    const 多 = await 读(财务, "合同", (await 变(12000)).id);
    expect(少?.ok && 少.提示).toEqual([expect.stringMatching(/多收了 .*1,000.*要走退款/)]);
    expect(多?.ok && 多.提示).toBeUndefined();
  });
  it("合同：有签回件给签回件，没有给现在的合同件", async () => {
    const k = await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 10000, currency: "CNY" } });
    await 附件("原合同.pdf", { projectId: 项目id, contractId: k.id });
    const c = await prisma.entContractChange.create({ data: { projectId: 项目id, contractId: k.id, kind: "改金额", oldAmount: 10000, oldCurrency: "CNY", newAmount: 9000, newCurrency: "CNY", reason: "编造原因", byUserId: 销售.id } });
    expect(await 读(财务, "合同", c.id)).toMatchObject({ ok: true, 原因: "编造原因", 原件: [{ name: "原合同.pdf" }] });
    await 附件("签回.pdf", { projectId: 项目id, contractChangeId: c.id });
    const r = await 读(财务, "合同", c.id);
    expect(r?.ok && r.原件.map((a) => a.name)).toEqual(["签回.pdf"]);
  });

  it("非财务直接调被拒；办过的回已经处理；开关关着回空", async () => {
    const p = await 回款(100);
    expect(await 读(销售, "到账", p.id)).toEqual({ ok: false, error: expect.stringContaining("财务") });
    await prisma.entProjectPayment.update({ where: { id: p.id }, data: { confirmedAt: T0 } });
    expect(await 读(财务, "到账", p.id)).toEqual({ ok: false, error: expect.stringContaining("已经处理") });
    const f = await prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId: p.id, amount: 1, currency: "CNY", byUserId: 销售.id, status: "已确认" } });
    expect(await 读(财务, "退款", f.id)).toEqual({ ok: false, error: expect.stringContaining("已经处理") });
    expect(await 读(财务, "合同", "没有")).toEqual({ ok: false, error: expect.stringContaining("已经处理") });
    await 开(false);
    expect(await 读(财务, "到账", p.id)).toBeNull();
  });
});
