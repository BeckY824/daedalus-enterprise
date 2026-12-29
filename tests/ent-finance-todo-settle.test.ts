/**
 * T-1283 财务待办里就地办结算（服务端）：看不到客户的财务读得到结算格、填得成、确认得成；
 * 面板不带客户名电话；别人先确认、连点只记一次；不是财务和切换视角都拒。数据都是编的，时间用固定毫秒数。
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
import { 填项目结算, 确认项目结算 } from "@/app/(app)/projects/actions";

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

const 读 = (u: 人) => 以(u, () => 读待办详情(u, "结算", 项目id));
const 项 = () => defaultClient.project.findUniqueOrThrow({ where: { id: 项目id } });
const 留痕数 = () => defaultClient.auditLog.count({ where: { entity: "Project", entityId: 项目id } });
const 空看到 = { 结算金额: null, 币种: null, 底价: null, 底价币种: null, 已开票金额: null };
const 填 = (u: 人) => 以(u, () => 填项目结算(项目id, { 看到的: 空看到, 结算金额: 240, 币种: "CNY", 底价: 100 } as never));
const 确认 = (u: 人) => 以(u, () => 确认项目结算(项目id, { 结算金额: 240, 币种: "CNY", 底价: 100, 底价币种: "CNY" }));

describe("财务待办里就地办结算", () => {
  it("看不到客户的财务：读得到结算格，填底价、确认都办得成，办完照旧看不到", async () => {
    expect(await 读(外财)).toMatchObject({ ok: true, 结算: { 能填: true } });
    expect(await 填(外财)).toMatchObject({ ok: true, 变了: true });
    expect(await 读(外财)).toMatchObject({ ok: true, 结算: { 金额: 240, 状态: "待确认", 底价: { 值: 100 } } });
    expect(await 确认(外财)).toMatchObject({ ok: true, 变了: true });
    expect(await 项()).toMatchObject({ settleStatus: "已确认", settleConfirmedById: 外财.id });
    expect(await 以(外财, async () => await prisma.project.count({ where: { id: 项目id } }))).toBe(0);
    expect((await 以(外财, () => 读财务待办(外财, 现在)))!.结算).toEqual([]);
  });
  it("面板读回来的东西不带客户名、电话", async () => {
    const r = await 读(外财);
    expect(r).toMatchObject({ ok: true });
    const 字 = JSON.stringify(r);
    expect(字).not.toContain("编造客户一");
    expect(字).not.toContain("13900000001");
  });
  it("别人先确认了：写明由谁确认，再点确认不写第二次", async () => {
    await 填(外财);
    expect(await 确认(财务)).toMatchObject({ ok: true, 变了: true });
    const 前 = await 项(), 痕 = await 留痕数();
    expect(await 读(外财)).toEqual({ ok: false, error: "已由 测试fin 确认过了" });
    expect(await 确认(外财)).toMatchObject({ ok: true, 变了: false });
    expect(await 项()).toMatchObject({ settleConfirmedById: 财务.id, settleConfirmedAt: 前.settleConfirmedAt });
    expect(await 留痕数()).toBe(痕);
  });
  it("连点两次确认只记一次", async () => {
    await 填(外财);
    const 痕 = await 留痕数();
    const 回 = await Promise.all([确认(外财), 确认(外财)]);
    expect(回.map((r) => (r as { 变了?: boolean }).变了).sort()).toEqual([false, true]);
    expect(await 留痕数()).toBe(痕 + 1);
  });
  it("不是财务的人直接调接口：拒绝，回话里没有金额", async () => {
    await 填(外财);
    for (const u of [销售, 只读]) {
      const 回们 = [await 读(u), await 填(u), await 确认(u)];
      for (const r of 回们) expect(r).toMatchObject({ ok: false });
      expect(JSON.stringify(回们)).not.toMatch(/240|250|100/);
    }
    expect(await 项()).toMatchObject({ settleStatus: "待确认", settleAmount: 240 });
  });
  it("切换视角看别人的：不能填也不能确认", async () => {
    await 填(外财);
    罐.票.set("crm_session", await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(管.id).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())));
    忘掉企业版范围();
    expect(await 开始视图(外财.id)).toMatchObject({ ok: true });
    忘掉企业版范围();
    我.人 = { ...外财 };
    expect(await 确认项目结算(项目id, { 结算金额: 240, 币种: "CNY", 底价: 100, 底价币种: "CNY" }).catch(() => ({ ok: false }))).toMatchObject({ ok: false });
    expect(await 填项目结算(项目id, { 看到的: { ...空看到, 结算金额: 240, 币种: "CNY", 底价: 100, 底价币种: "CNY" }, 结算金额: 300, 币种: "CNY" } as never).catch(() => ({ ok: false }))).toMatchObject({ ok: false });
    expect(await 项()).toMatchObject({ settleStatus: "待确认", settleAmount: 240 });
  });
  // E-1686：原来看得到客户的财务只有「打开」，跳到项目页找不到在哪办；改成也给面板，「打开」链留着
  it("看得到客户的财务：也能就地办，「打开」链还在；面板读得到、确认得成", async () => {
    const 看得到 = (await 以(管, () => 读财务待办(管, 现在)))!.结算;
    expect(看得到).toHaveLength(1);
    expect(看得到[0].链).not.toBe("");
    expect(看得到[0].能办).toBe(true);
    expect(await 读(管)).toMatchObject({ ok: true });
    const 看不到 = (await 以(外财, () => 读财务待办(外财, 现在)))!.结算;
    expect(看不到[0]).toMatchObject({ 链: "", 能办: true });
    expect(await 填(管)).toMatchObject({ ok: true });
    expect(await 确认(管)).toMatchObject({ ok: true });
    expect((await 以(管, () => 读财务待办(管, 现在)))!.结算).toHaveLength(0);
  });
  it("看得到客户的财务，客户在公海：不给办", async () => {
    await defaultClient.project.update({ where: { id: 项目id }, data: { pooledAt: 现在 } });
    for (const x of (await 以(管, () => 读财务待办(管, 现在)))!.结算) expect(x.能办).toBe(false);
    expect(await 读(管)).toMatchObject({ ok: false });
  });
});
