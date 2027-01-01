/**
 * T-1240 / T-1241 / T-1077：确认到账、退款时服务端核点开时看到的钱；看不到客户的财务只放行待办这一条的原件；退完还剩；补充协议的合计。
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
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份 } from "@/lib/biz-core/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/biz-core/permissions";
import { 北京日 } from "@/lib/biz-core/cn-workday";
import { 读待办详情Action } from "@/packs/finance/ui/invoicing/board/todo-detail-actions";
import { POST as 传 } from "@/app/api/attachments/route";
import { GET as 取件 } from "@/app/api/attachments/[id]/route";
import { 确认回款Action } from "@/packs/finance/ui/projects/id/proof-actions";
import { 确认退款 } from "@/packs/finance/ui/projects/id/finance/refund-actions";
import { 附件文件 } from "@/lib/biz-core/attachments";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import fs from "node:fs";
import path from "node:path";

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

const 办 = async <T,>(u: 人, f: () => Promise<T>) => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, f); } finally { mocks.user = null; } };
const 下载 = (u: 人, id: string) => 办(u, async () => (await 取件(new Request(`http://x/api/attachments/${id}`), { params: Promise.resolve({ id }) })).status);
const 落盘 = (id: string) => { fs.mkdirSync(path.dirname(附件文件(id)), { recursive: true }); fs.writeFileSync(附件文件(id), "x"); };
const 改过话 = { ok: false, error: "金额刚改过，刷新再看" };

describe("确认时核点开看到的钱", () => {
  it("到账：金额或币种变了就拒、不确认；一致照常", async () => {
    const p = await 回款(5000);
    for (const 看到的 of [{ 金额: 4000, 币种: "CNY" }, { 金额: 5000, 币种: "USD" }]) {
      expect(await 办(财务, () => 确认回款Action(p.id, "cash", 看到的))).toEqual(改过话);
    }
    expect((await prisma.entProjectPayment.findUnique({ where: { id: p.id } }))!.confirmedAt).toBeNull();
    expect(await 办(财务, () => 确认回款Action(p.id, "cash", { 金额: 5000, 币种: "CNY" }))).toMatchObject({ ok: true });
  });

  it("退款：同样核金额和币种", async () => {
    const p = await 回款(12000, { confirmedAt: T0, confirmedById: 财务.id });
    const f = await prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId: p.id, amount: 1000, currency: "CNY", byUserId: 销售.id } });
    for (const 看到的 of [{ 金额: 900, 币种: "CNY" }, { 金额: 1000, 币种: "USD" }]) {
      expect(await 办(财务, () => 确认退款(f.id, 看到的))).toEqual(改过话);
    }
    expect((await prisma.entRefund.findUnique({ where: { id: f.id } }))!.status).toBe("待确认");
    expect(await 办(财务, () => 确认退款(f.id, { 金额: 1000, 币种: "CNY" }))).toEqual({ ok: true });
  });
});

describe("看不到客户的财务点开待办原件", () => {
  let 外财: 人;
  beforeEach(async () => {
    外财 = await 造人("fin2", "测试财务乙", "SALES", "sales");
    开票列表财务.add(外财.id);
  });

  it("合同件：只给这一条待办摆出来的那几份，办完收回", async () => {
    await 上传("合同一.pdf", "合同", 0);
    await 上传("方案.pdf", "方案", 1);
    const [合同件, 方案件] = await Promise.all(["合同一.pdf", "方案.pdf"].map((name) => prisma.attachment.findFirstOrThrow({ where: { name } })));
    expect(await 下载(外财, 合同件.id)).toBe(404);
    const c = await 变更();
    expect(await 下载(外财, 合同件.id)).toBe(200);
    expect(await 下载(外财, 方案件.id)).toBe(404);
    await prisma.entContractChange.update({ where: { id: c.id }, data: { status: "已拒绝" } });
    expect(await 下载(外财, 合同件.id)).toBe(404);
  });

  it("到账凭证和退款那笔的凭证：待办上的放行；退回的、办过的、非财务照拒", async () => {
    await 记启用时间(T0);
    const p = await 回款(5000);
    const 证 = await 附件("回单.png", { sha256: "a1", paymentId: p.id, projectId: 项目id });
    const 退的 = await 附件("退回的.png", { sha256: "a2", paymentId: p.id, projectId: 项目id, returnedAt: T0 });
    落盘(证.id); 落盘(退的.id);
    const 外人 = await 造人("s9", "测试销售乙", "SALES", "sales");
    expect(await 下载(外财, 证.id)).toBe(200);
    expect(await 下载(外财, 退的.id)).toBe(404);
    expect(await 下载(外人, 证.id)).toBe(404);
    await prisma.entProjectPayment.update({ where: { id: p.id }, data: { confirmedAt: T0 } });
    expect(await 下载(外财, 证.id)).toBe(404);
    await prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId: p.id, amount: 1, currency: "CNY", byUserId: 销售.id } });
    expect(await 下载(外财, 证.id)).toBe(200);
  });
});

describe("读法带出的数", () => {
  it("退完还剩按同一笔、同币种算；币种对不上不算", async () => {
    const p = await 回款(12000, { confirmedAt: T0, confirmedById: 财务.id });
    const 别笔 = await 回款(500, { confirmedAt: T0 });
    const 退 = (amount: number, 补: Record<string, unknown> = {}) => prisma.entRefund.create({ data: { projectId: 项目id, kind: "退多付", paymentId: p.id, amount, currency: "CNY", byUserId: 销售.id, ...补 } });
    await 退(500.1, { status: "已确认" });
    await 退(300, { status: "已撤回" });
    await 退(200, { status: "已确认", paymentId: 别笔.id });
    const f = await 退(1000.2);
    expect(await 读(财务, "退款", f.id)).toMatchObject({ ok: true, 退款账: { 原到账: 12000, 已退: 500.1, 还剩: 10499.7 } });
    await 退(1, { status: "已确认", currency: "USD" });
    expect(await 读(财务, "退款", f.id)).toMatchObject({ ok: true, 退款账: null });
  });

  it("补充协议：原合计和加上后合计，减的照减，异币种分开列", async () => {
    await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 10000, currency: "CNY" } });
    const 补 = (newAmount: number, newCurrency = "CNY") => prisma.entContractChange.create({ data: { projectId: 项目id, kind: "补充协议", newAmount, newCurrency, reason: "编造原因", byUserId: 销售.id } });
    const 读合 = async (id: string) => { const r = await 读(财务, "合同", id); if (!r?.ok) throw new Error("x"); return [r.种类, r.合计]; };
    const 原 = [{ 币种: "CNY", 数: 10000 }];
    expect(await 读合((await 补(20000)).id)).toEqual(["补充协议", { 原, 后: [{ 币种: "CNY", 数: 30000 }] }]);
    expect(await 读合((await 补(-1000)).id)).toEqual(["补充协议", { 原, 后: [{ 币种: "CNY", 数: 9000 }] }]);
    expect(await 读合((await 补(2000, "USD")).id)).toEqual(["补充协议", { 原, 后: [...原, { 币种: "USD", 数: 2000 }] }]);
  });
});
