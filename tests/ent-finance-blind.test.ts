/**
 * 看不到项目的财务（T-1257）：确认取消、改留下金额、退回订单确认、退回开通前已发货、传签好件，按单号办得成；
 * 不在名单、公海、已删、切换视图照旧拒。数据都是编的；时间用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 罐 = vi.hoisted(() => ({ 票: new Map<string, string>() }));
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

import { SignJWT } from "jose";
import { prisma, defaultClient } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 规则 } from "@/lib/enterprise/rules";
import { 记启用时间 } from "@/lib/project/finance-board/settings";
import { 开始视图 } from "@/app/(app)/view-as-actions";
import { 确认取消, 改留下金额, 取消话 } from "@/lib/project/finance-board/cancel-db";
import { 退回订单确认 } from "@/lib/project/finance-board/contract-extra-db";
import { 退回开通前已发货 } from "@/lib/project/finance-board/shipment-db";
import { 读待办详情 } from "@/lib/project/finance-board/todo-detail";
import { 待核取消们 } from "@/lib/project/finance-board/cancel-pending";
import { 发起变更, 审变更, 传签好件 } from "@/lib/project/finance-board/contract-change-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 外财: 人, 只读: 人, 项目id = "", 合同id = "";
const T0 = 1_900_000_000_000, 天 = 86_400_000, 现在 = new Date(T0);
const 件 = { name: "signed.pdf", mime: "application/pdf", 字节: new Uint8Array([1, 2, 3]) };
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => 以谁的身份(u.id, fn);

beforeEach(async () => {
  罐.票.clear();
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin"); 外财 = await 造人("fin2", "SALES", "sales"); 只读 = await 造人("ro", "SALES", "admin");
  开票列表财务.add(财务.id); 开票列表财务.add(外财.id);
  await setSetting("business", { projectMode: true });
  await setSetting(可标已开票键, [财务.id, 外财.id]);
  await setSetting(规则.按组织看客户.key, true);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", contractAmount: 250, contractCurrency: "CNY" } })).id;
  合同id = (await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "主合同", amount: 150, currency: "CNY" } })).id;
  await prisma.entProjectContract.create({ data: { projectId: 项目id, kind: "补充协议", amount: 100, currency: "CNY" } });
  for (const k of ["finance-mgmt", "finance-board", "finance-proof", "invoice-by-amount"] as const) await 写能力开关(k, true);
  await 写能力开关(能力表.多合同, true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
  await 记启用时间(new Date(T0 - 天));
  invalidateSettingsCache(); 忘掉企业版范围();
  expect(await 以(外财, async () => await prisma.project.count({ where: { id: 项目id } }))).toBe(0);
});
afterEach(() => { 开票列表财务.delete(财务.id); 开票列表财务.delete(外财.id); 罐.票.clear(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await defaultClient.$disconnect(); });

const 财行 = () => defaultClient.entProjectFinance.findUnique({ where: { projectId: 项目id } });
const 取消项目 = async () => {
  await prisma.projectExceptionCategory.upsert({ where: { id: "dispute-cancel" }, update: {}, create: { id: "dispute-cancel", name: "纠纷取消", sort: 0 } });
  await defaultClient.project.update({ where: { id: 项目id }, data: { result: "异常状态", exceptionCategoryId: "dispute-cancel", closedAt: 现在 } });
};
const 订单确认过 = () => defaultClient.entProjectFinance.create({ data: { projectId: 项目id, orderAmount: 250, orderCurrency: "CNY", orderConfirmAt: 现在, orderConfirmById: 销售.id } });
const 标过已发 = () => defaultClient.entProjectFinance.create({ data: { projectId: 项目id, preShipped: true, preShippedById: 销售.id, preShippedAt: 现在 } });
/** 订单确认页上的版本号：从看得到的人那张卡上拿 */
const 版 = async () => { const { 读合同补充卡 } = await import("@/lib/project/finance-board/contract-extra-db"); return (await 以(销售, () => 读合同补充卡(销售, 项目id)))!.版; };
/** 发起改主合同 → 财务同意，停在「等传签好件」 */
const 同意过的变更 = async (amount: number) => {
  const r = await 以(销售, () => 发起变更(销售, 项目id, { kind: "改金额", contractId: 合同id, amount, currency: "CNY", reason: "客户改量" }));
  expect(r).toMatchObject({ ok: true });
  const id = (r as { id: string }).id;
  expect(await 以(财务, () => 审变更(财务, id, { 同意: true, 看到的: "待审" }))).toMatchObject({ ok: true });
  return id;
};
const 变更 = (id: string) => defaultClient.entContractChange.findUniqueOrThrow({ where: { id } });
const 传 = (u: 人, id: string, amount: number) => 以(u, () => 传签好件(u, id, { amount, currency: "CNY", 文件: 件 }, 现在));
/** 抛错和回话都算拒 */
const 结果 = (p: Promise<{ ok: boolean }>) => p.catch(() => ({ ok: false }));

describe("看不到项目的财务按单办", () => {
  it("确认取消、改留下金额：办得成", async () => {
    await 取消项目();
    expect(await 以(外财, () => 确认取消(外财, 项目id, { keep: 100 }, 现在))).toMatchObject({ ok: true });
    expect(await 财行()).toMatchObject({ cancelStatus: "已核", cancelKeepAmount: 100, cancelById: 外财.id });
    expect(await 以(外财, () => 改留下金额(外财, 项目id, { keep: 80 }, 现在))).toMatchObject({ ok: true });
    expect(await 财行()).toMatchObject({ cancelKeepAmount: 80 });
    // 办完照旧看不到
    expect(await 以(外财, async () => await prisma.project.count({ where: { id: 项目id } }))).toBe(0);
  });
  it("确认取消：不在名单的办不了", async () => {
    await 取消项目();
    expect(await 以(只读, () => 确认取消(只读, 项目id, { keep: 100 }, 现在))).toEqual({ ok: false, error: 取消话.只财务 });
    expect(await 财行()).toBeNull();
  });
  it("退回订单确认：办得成；不在名单的办不了", async () => {
    await 订单确认过();
    const v = await 版();
    expect((await 结果(以(只读, () => 退回订单确认(只读, 项目id, "数不对", v, 现在)))).ok).toBe(false);
    expect((await 财行())!.orderConfirmAt).not.toBeNull();
    expect(await 以(外财, () => 退回订单确认(外财, 项目id, "数不对", v, 现在))).toMatchObject({ ok: true });
    expect((await 财行())!.orderConfirmAt).toBeNull();
  });
  it("退回开通前已发货：办得成；不在名单的办不了", async () => {
    await 标过已发();
    expect((await 结果(以(只读, () => 退回开通前已发货(只读, 项目id, "没发过", 现在)))).ok).toBe(false);
    expect((await 财行())!.preShipped).toBe(true);
    expect(await 以(外财, () => 退回开通前已发货(外财, 项目id, "没发过", 现在))).toMatchObject({ ok: true });
    expect((await 财行())!.preShipped).toBe(false);
  });
  it("传签好件：按全部合同合计比参考底价，读不全不能放过去", async () => {
    const id = await 同意过的变更(80); // 合计 80 + 100 = 180
    await defaultClient.entProjectFinance.create({ data: { projectId: 项目id, suggestedPrice: 200, suggestedCurrency: "CNY", priceAt: 现在, quotedBy: "测试" } });
    expect((await 结果(传(外财, id, 80))).ok).toBe(false);
    expect((await 变更(id)).status).toBe("已同意");
  });
  it("传签好件：办得成，提示里不带金额；不在名单的办不了", async () => {
    const id = await 同意过的变更(80);
    await defaultClient.entProjectPayment.create({ data: { projectId: 项目id, paidAt: 现在, currency: "CNY", amount: 250, userId: 销售.id, confirmedAt: 现在, confirmedById: 财务.id } });
    expect((await 结果(传(只读, id, 80))).ok).toBe(false);
    const r = await 传(外财, id, 80);
    expect(r).toMatchObject({ ok: true, status: "已生效" });
    const 提示 = (r as { 提示?: string[] }).提示!;
    expect(提示).toHaveLength(1);
    expect(提示[0]).not.toMatch(/\d/);
    expect((await defaultClient.entProjectContract.findUnique({ where: { id: 合同id } }))!.amount).toBe(80);
  });
});

describe("待办「确认取消」面板（T-1283）", () => {
  const 读 = (u: 人) => 以(u, () => 读待办详情(u, "取消", 项目id));
  const 应给 = { ok: true, 现: { 金额: 250, 币种: "CNY" } };
  it("看得到的财务：读得到、能办", async () => {
    await 取消项目();
    expect(await 读(财务)).toMatchObject(应给);
    expect(await 以(财务, () => 确认取消(财务, 项目id, { keep: 100 }, 现在))).toMatchObject({ ok: true });
  });
  it("看不到客户的财务：办这一单时看到底价，办完仍看不到项目", async () => {
    await 取消项目();
    expect(await 读(外财)).toMatchObject(应给);
    expect(await 以(外财, () => 确认取消(外财, 项目id, { keep: 100 }, 现在))).toMatchObject({ ok: true });
    expect(await 读(外财)).toMatchObject({ ok: false });
    expect(await 以(外财, async () => await prisma.project.count({ where: { id: 项目id } }))).toBe(0);
  });
  it("已进公海的待核取消单：还在待办里，说领回后再核，不说处理过", async () => {
    await 取消项目();
    await defaultClient.project.update({ where: { id: 项目id }, data: { pooledAt: 现在 } });
    expect(await 待核取消们()).toContain(项目id);
    expect(await 读(外财)).toEqual({ ok: false, error: "客户已进公海，领回后再核" });
  });
  it("别人先办掉了：再读、再办都说已处理", async () => {
    await 取消项目();
    expect(await 读(外财)).toMatchObject(应给);
    expect(await 以(财务, () => 确认取消(财务, 项目id, { keep: 100 }, 现在))).toMatchObject({ ok: true });
    expect(await 读(外财)).toEqual({ ok: false, error: "这一条已经处理过了，刷新看看" });
    expect(await 以(外财, () => 确认取消(外财, 项目id, { keep: 80 }, 现在))).toMatchObject({ ok: false });
    expect(await 财行()).toMatchObject({ cancelKeepAmount: 100, cancelById: 财务.id });
  });
});

describe("按单办照旧拒的", () => {
  /** 四件活各备一份，返回 外财 去办的动作 */
  const 备齐 = async () => {
    const id = await 同意过的变更(120);
    await 订单确认过();
    await defaultClient.entProjectFinance.update({ where: { projectId: 项目id }, data: { preShipped: true } });
    const v = await 版();
    await 取消项目();
    return {
      确认取消: () => 确认取消(外财, 项目id, { keep: 100 }, 现在),
      退回订单确认: () => 退回订单确认(外财, 项目id, "数不对", v, 现在),
      退回开通前已发货: () => 退回开通前已发货(外财, 项目id, "没发过", 现在),
      传签好件: () => 传签好件(外财, id, { amount: 120, currency: "CNY", 文件: 件 }, 现在),
    };
  };
  const 快照 = async () => JSON.stringify([await defaultClient.entProjectFinance.findMany(), await defaultClient.entContractChange.findMany(), await defaultClient.entProjectContract.findMany()]);
  const 全拒 = async (动: Record<string, () => Promise<{ ok: boolean }>>, 跑: (fn: () => Promise<{ ok: boolean }>) => Promise<{ ok: boolean }>) => {
    const 前 = await 快照();
    for (const [名, fn] of Object.entries(动)) expect((await 结果(跑(fn))).ok, 名).toBe(false);
    expect(await 快照()).toBe(前);
  };

  it("公海项目", async () => {
    const 动 = await 备齐();
    await defaultClient.project.update({ where: { id: 项目id }, data: { pooledAt: 现在, poolPrevOwnerId: 外财.id } });
    忘掉企业版范围();
    // 看得到公海单的财务照老规矩走；这条管看不到的（他放回公海的单，原负责人回避）
    expect(await 以(外财, async () => await prisma.project.count({ where: { id: 项目id } }))).toBe(0);
    await 全拒(动, (fn) => 以(外财, fn));
  });
  it("已删项目", async () => {
    const 动 = await 备齐();
    await defaultClient.project.update({ where: { id: 项目id }, data: { deletedAt: 现在 } });
    忘掉企业版范围();
    await 全拒(动, (fn) => 以(外财, fn));
  });
  it("只读账号（不在财务名单）", async () => {
    const 动 = await 备齐();
    开票列表财务.delete(外财.id);
    await defaultClient.entMember.update({ where: { userId: 外财.id }, data: { bizRole: "admin" } });
    await setSetting(可标已开票键, [财务.id]);
    invalidateSettingsCache(); 忘掉企业版范围();
    await 全拒(动, (fn) => 以(外财, fn));
  });
  it("切换成看别人视图", async () => {
    const 动 = await 备齐();
    罐.票.set("crm_session", await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(管.id).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())));
    忘掉企业版范围();
    expect(await 开始视图(外财.id)).toMatchObject({ ok: true });
    忘掉企业版范围();
    await 全拒(动, (fn) => fn());
  });
});
