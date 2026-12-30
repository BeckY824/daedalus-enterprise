/**
 * 1212A-67D 第二轮审后修的服务端部分（连库）：填结算 / 补结算底价带「打开时看到的」，库里不一样就拒、别人的不被盖回去；两人同时存只成一个。
 * 测试数据都是编的；时间用注入的固定时钟，不依赖今天的日期。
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
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 填结算, 确认结算 } from "@/packs/finance/lib/settle-write";
import { 填数对不上话 } from "@/lib/project/settle-words";
import { 存项目底价 } from "@/packs/finance/lib/commission-db";
import { 开票列表财务 } from "@/lib/enterprise/permissions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人;

const 基 = 1_950_000_000_000; // 固定的一个毫秒时刻（只当「基准」用，不代表哪一天）
const 时 = (分: number) => new Date(基 + 分 * 60_000);

const 造人 = async (key: string, name: string, role: string, bizRole: string | null, line: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 读项目 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
const 开 = async (on: boolean) => { await 写能力开关("finance-mgmt", on); };

let 项目id = "";
const 原开票财务 = [...开票列表财务];
afterEach(() => { 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 销售.id } });
  const p = await prisma.project.create({
    data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY" },
  });
  项目id = p.id;
  invalidateSettingsCache();
  忘掉企业版范围();
  await 开(true);
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

const 填 = (u: 人, 金额 = 110000, 币 = "CNY", 补: Record<string, unknown> = {}, 分 = 1) => 以(u, () => 填结算(u, 项目id, { 结算金额: 金额, 币种: 币, ...补 } as never, 时(分)));
const 读底价 = () => prisma.entCommission.findUnique({ where: { projectId: 项目id } });
const 看 = (x: Partial<{ 结算金额: number | null; 币种: string | null; 底价: number | null; 底价币种: string | null; 已开票金额: number | null }> = {}) =>
  ({ 结算金额: null, 币种: null, 底价: null, 底价币种: null, 已开票金额: null, ...x });

describe("填结算带看到的：别人刚改的不被盖回去", () => {
  it("乙改了结算金额，甲拿着旧的只补底价 = 被拒，乙的金额还在、底价没写进去", async () => {
    expect(await 填(财务, 110000, "CNY", { 看到的: 看() })).toMatchObject({ ok: true });
    // 甲、乙都看到 110000
    const 旧 = 看({ 结算金额: 110000, 币种: "CNY" });
    expect(await 填(管, 120000, "CNY", { 看到的: 旧 }, 2)).toMatchObject({ ok: true });
    const r = await 填(财务, 110000, "CNY", { 底价: 80000, 看到的: 旧 }, 3);
    expect(r).toEqual({ ok: false, error: 填数对不上话 });
    expect((await 读项目()).settleAmount).toBe(120000);
    expect(await 读底价()).toBeNull();
  });
  it("币种、已开票金额、底价被别人改过都拒；看到的格式不对也拒；不传 = 不查（脚本、老用例）", async () => {
    await 填(财务, 110000, "CNY", { 已开票金额: 5000, 底价: 80000, 看到的: 看() });
    const 对 = 看({ 结算金额: 110000, 币种: "CNY", 已开票金额: 5000, 底价: 80000, 底价币种: "CNY" });
    for (const 错 of [{ 币种: "USD" }, { 已开票金额: 6000 }, { 底价: 70000 }, { 底价币种: "USD" }, { 结算金额: 109999 }]) {
      expect(await 填(管, 130000, "CNY", { 看到的: { ...对, ...错 } }, 4)).toEqual({ ok: false, error: 填数对不上话 });
    }
    expect(await 填(管, 130000, "CNY", { 看到的: { 结算金额: Number.NaN } }, 4)).toEqual({ ok: false, error: 填数对不上话 });
    expect((await 读项目()).settleAmount).toBe(110000);
    expect(await 填(管, 130000, "CNY", { 看到的: 对 }, 5)).toMatchObject({ ok: true, 变了: true });
    expect(await 填(管, 140000, "CNY", {}, 6)).toMatchObject({ ok: true, 变了: true });
  });
  it("两人拿着同一份旧数同时存，只成一个，另一个被拒", async () => {
    await 填(财务, 110000, "CNY", { 看到的: 看() });
    const 旧 = 看({ 结算金额: 110000, 币种: "CNY" });
    const [a, b] = await Promise.all([填(财务, 111111, "CNY", { 看到的: 旧 }, 2), 填(管, 122222, "CNY", { 看到的: 旧 }, 3)]);
    expect([a.ok, b.ok].filter(Boolean).length).toBe(1);
    const 败 = a.ok ? b : a;
    expect(败).toEqual({ ok: false, error: 填数对不上话 });
    expect([111111, 122222]).toContain((await 读项目()).settleAmount);
  });
});

describe("补结算底价带看到的结算币种和底价", () => {
  const 补 = (u: 人, v: number | null, 看到的: object | undefined, 分 = 8) => 以(u, () => 存项目底价(u, 项目id, v, 时(分), 看到的 as never));
  it("乙改了结算币种或补过底价，甲拿旧的补 = 被拒；对得上才写", async () => {
    await 填(财务, 110000, "CNY", { 看到的: 看() });
    await 以(管, async () => { return 确认结算(管, 项目id, { 结算金额: 110000, 币种: "CNY", 底价: null }, 时(2)); });
    expect(await 补(财务, 5000, { 结算币种: "USD", 底价: null, 底价币种: null })).toEqual({ ok: false, error: 填数对不上话 });
    expect(await 读底价()).toBeNull();
    expect(await 补(财务, 5000, { 结算币种: "CNY", 底价: 1, 底价币种: "CNY" })).toEqual({ ok: false, error: 填数对不上话 });
    expect(await 补(财务, 5000, { 结算币种: "CNY", 底价: null, 底价币种: null })).toMatchObject({ ok: true, 变了: true, 订单底价: true });
    expect((await 读底价())?.basePrice).toBe(5000);
  });
  it("页面 action 没传看到的（action 把缺省换成 null）= 对不上，系统管理员和财务都拒；管理员拿旧页（币种 / 底价对不上）也拒；库里不动", async () => {
    await 填(财务, 110000, "CNY", { 看到的: 看() });
    await 以(管, async () => 确认结算(管, 项目id, { 结算金额: 110000, 币种: "CNY", 底价: null }, 时(2)));
    expect(await 补(管, 5000, null as never)).toEqual({ ok: false, error: 填数对不上话 });
    expect(await 补(财务, 5000, null as never)).toEqual({ ok: false, error: 填数对不上话 });
    expect(await 补(管, 5000, { 结算币种: "USD", 底价: null, 底价币种: null })).toEqual({ ok: false, error: 填数对不上话 });
    expect(await 读底价()).toBeNull();
    // 系统管理员带对的「看到的」才写，币种记结算币种
    expect(await 补(管, 5000, { 结算币种: "CNY", 底价: null, 底价币种: null })).toMatchObject({ ok: true, 变了: true, 订单底价: true });
    expect((await 读底价())?.basePriceCurrency).toBe("CNY");
  });
});
