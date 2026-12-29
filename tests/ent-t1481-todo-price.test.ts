/**
 * T-1481 待填参考底价在右侧面板里填（服务端）：取数与权限、旧值核对。数据都是编的，时间用固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 罐 = vi.hoisted(() => ({ 票: new Map<string, string>() }));
const 我 = vi.hoisted(() => ({ 人: null as unknown }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({
    get: (n: string) => (罐.票.has(n) ? { name: n, value: 罐.票.get(n)! } : undefined),
    set: (n: string, v: string) => void 罐.票.set(n, v),
    delete: (n: string) => void 罐.票.delete(n),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 我.人 }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { SignJWT } from "jose";
import { prisma, defaultClient } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 规则 } from "@/lib/enterprise/rules";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { 开始视图 } from "@/app/(app)/view-as-actions";
import { 读待办详情 } from "@/lib/project/finance-board/todo-detail";
import { 读财务待办 } from "@/lib/project/finance-board/board-todo";
import { 存建议价 } from "@/lib/project/finance-board/price-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 外财: 人, 只读: 人, 项目id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000, 现在 = new Date(T0);
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 我.人 = { ...u }; return 以谁的身份(u.id, fn); };

beforeEach(async () => {
  罐.票.clear();
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 外财 = await 造人("fin2", "SALES", "sales"); 只读 = await 造人("ro", "SALES", "admin");
  开票列表财务.add(财务.id); 开票列表财务.add(外财.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id, 外财.id]);
  await setSetting(规则.按组织看客户.key, true);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", result: "交付结清", closedAt: 现在, contractAmount: 250, contractCurrency: "CNY" } })).id;
  for (const k of ["finance-mgmt", "finance-board"] as const) await 写能力开关(k, true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache(); 忘掉企业版范围();
  expect(await 以(外财, async () => await prisma.project.count({ where: { id: 项目id } }))).toBe(0);
});
afterEach(() => { 开票列表财务.delete(财务.id); 开票列表财务.delete(外财.id); 罐.票.clear(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await defaultClient.$disconnect(); });

const 读 = (u: 人) => 以(u, () => 读待办详情(u, "底价", 项目id));
const 存 = (u: 人, price: number, 看到的?: { price: number; currency: string; quotedBy?: string } | null, quotedBy = "编造工程师") =>
  以(u, () => 存建议价(u, 项目id, { price, currency: "USD", quotedBy, 看到的: 看到的 && { quotedBy: "编造工程师", ...看到的 } }));
const 改项目 = (data: object) => defaultClient.project.update({ where: { id: 项目id }, data });
const 价 = async () => (await defaultClient.entProjectFinance.findUnique({ where: { projectId: 项目id } }))?.suggestedPrice ?? null;

describe("待填参考底价面板", () => {
  beforeEach(async () => {
    await 改项目({ node: "方案敲定", result: null, currency: "USD", productNeeds: JSON.stringify(["硬件定制"]), createdAt: new Date(T0) });
    await defaultClient.attachment.create({ data: { projectId: 项目id, tag: "方案", name: "编造方案.pdf", mime: "application/pdf", size: 1, sha256: "x", userId: 销售.id } });
  });

  it("清单里的那条：打得开的财务读得到报价金额、币种、方案附件，不带客户电话", async () => {
    const r = await 读(财务);
    expect(r).toMatchObject({ ok: true, 现: { 币种: "USD" }, 底价: { 页: { 能看: true, 能填: true, 价: null }, 方案: [{ name: "编造方案.pdf" }] } });
    expect(JSON.stringify(r)).not.toContain("13900000001");
  });
  it("打不开项目的财务、非财务：拒，回包里没有底价那块", async () => {
    for (const u of [外财, 销售]) {
      const r = await 读(u);
      expect(r).toMatchObject({ ok: false });
      expect(r).not.toHaveProperty("底价");
    }
  });
  it("丢单、公海、已经填过的不给开，拒的话里不带数", async () => {
    await 改项目({ result: "丢单" });
    expect(await 读(财务)).toMatchObject({ ok: false });
    await 改项目({ result: null, pooledAt: new Date(T0) });
    expect(await 读(财务)).toMatchObject({ ok: false, error: expect.stringContaining("公海") });
    await 改项目({ pooledAt: null });
    expect(await 存(财务, 4321, null)).toMatchObject({ ok: true });
    const r = await 读(财务);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("填过") });
    expect(JSON.stringify(r)).not.toContain("4321");
  });
  it("带旧值保存：别人先填了不直接盖，回他填的数；带上新看到的再存才换", async () => {
    expect(await 存(财务, 100, null)).toMatchObject({ ok: true });
    const r = await 存(财务, 200, null);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("要不要换成你的"), 刚填: { price: 100, currency: "USD" } });
    expect(await 价()).toBe(100);
    expect(await 存(财务, 200, { price: 100, currency: "USD" })).toMatchObject({ ok: true });
    expect(await 价()).toBe(200);
  });
  it("价没变、只有「谁报的」被改过：也不直接盖", async () => {
    const 谁报 = async () => (await defaultClient.entProjectFinance.findUnique({ where: { projectId: 项目id } }))?.quotedBy;
    expect(await 存(财务, 100, null)).toMatchObject({ ok: true });
    const 旧 = { price: 100, currency: "USD" };
    expect(await 存(财务, 100, 旧, "编造乙")).toMatchObject({ ok: true });
    expect(await 存(财务, 100, 旧, "编造丙")).toMatchObject({ ok: false, 刚填: { price: 100, quotedBy: "编造乙" } });
    expect(await 谁报()).toBe("编造乙");
    expect(await 存(财务, 100, { ...旧, quotedBy: "编造乙" }, "编造丙")).toMatchObject({ ok: true });
    expect(await 谁报()).toBe("编造丙");
  });
  it("看到的价又被清空了：也先提示", async () => {
    const r = await 存(财务, 200, { price: 100, currency: "USD" });
    expect(r).toMatchObject({ ok: false, 刚填: null });
    expect(await 价()).toBe(null);
  });
  it("打不开项目的财务存不了", async () => {
    expect(await 存(外财, 100, null).catch(() => ({ ok: false }))).toMatchObject({ ok: false });
    expect(await 价()).toBe(null);
  });
});
