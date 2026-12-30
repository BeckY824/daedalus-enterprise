/**
 * 结算金额、底价可填算式的服务端（1218A T-0507）：数是按算式算的 → 服务端自己再算一遍，对不上拒；
 * 原式进操作日志（结算金额写摘要和明细，底价只写明细，摘要里不露底价）；不传算式的旧写法逐字不变；
 * 入口：填结算（金额、底价）和补结算底价（存项目底价 action）。数据都是编的，时间用注入的固定时钟。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 填结算 } from "@/packs/finance/lib/settle-write";
import { 存项目底价 } from "@/packs/finance/ui/projects/commission-actions";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 财务: 人, 销售: 人;
let 项目id = "";
const 基 = 1_950_000_000_000;
const 时 = (分: number) => new Date(基 + 分 * 60_000);
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 原财务 = [...开票列表财务];
const 填 = (u: 人, 入: Record<string, unknown>, 分 = 1) => 以(u, () => 填结算(u, 项目id, { 结算金额: 110000, 币种: "CNY", ...入 } as never, 时(分)));
const 填日志 = () => prisma.auditLog.findMany({ where: { entity: "Project", entityId: 项目id, action: "settle-fill" } });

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
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY", contractAmount: 120000, contractCurrency: "CNY" } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
  await 写能力开关("finance-mgmt", true);
});
afterEach(() => { 开票列表财务.clear(); for (const id of 原财务) 开票列表财务.add(id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

describe("填结算带算式", () => {
  it("算式和数对得上：存数，摘要写结算金额的原式，明细两个原式都在，底价的钱数和原式都不进摘要", async () => {
    const r = await 填(财务, { 结算金额: 106000, 底价: 80000, 算式: { 结算金额: "100000*1.06", 底价: "(50000+30000)" } });
    expect(r).toMatchObject({ ok: true, 变了: true });
    expect(await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).toMatchObject({ settleAmount: 106000, settleStatus: "待确认" });
    expect((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: 项目id } })).basePrice).toBe(80000);
    const [日志] = await 填日志();
    expect(日志.summary).toContain("按算式 100000*1.06");
    expect(日志.summary).not.toContain("50000+30000");
    expect(日志.summary).not.toContain("80000");
    expect(JSON.parse(日志.detail!).算式).toEqual({ 结算金额: "100000*1.06", 底价: "(50000+30000)" });
  });
  it("浏览器传来的数和算式对不上：拒、库里不动、没有日志", async () => {
    const r = await 填(财务, { 结算金额: 999999, 算式: { 结算金额: "100000*1.06" } });
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("对不上");
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).settleAmount).toBeNull();
    expect(await 填日志()).toHaveLength(0);
  });
  it("底价的数和算式对不上、算式本身有错（除以 0、负数、不是字符串）、算式带了底价却没传底价：都拒", async () => {
    for (const 入 of [
      { 底价: 1, 算式: { 底价: "100*2" } },
      { 算式: { 结算金额: "100/0" } },
      { 算式: { 结算金额: "5-10" } },
      { 算式: { 结算金额: 123 } },
      { 算式: { 底价: "100*2" } },
      { 算式: "100*2" },
    ]) {
      const r = await 填(财务, 入);
      expect(r, JSON.stringify(入)).toMatchObject({ ok: false });
    }
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目id } })).settleAmount).toBeNull();
  });
  it("不传算式 = 旧写法：摘要、明细和原来一字不差（没有「按算式」、没有算式键）", async () => {
    expect(await 填(财务, {})).toMatchObject({ ok: true });
    const [日志] = await 填日志();
    expect(日志.summary).not.toContain("算式");
    expect(JSON.parse(日志.detail!)).not.toHaveProperty("算式");
  });
  it("算式只对得上就行，大小写 / 全角 / 百分号都按同一个解析器；销售照旧不能填", async () => {
    expect(await 填(管, { 结算金额: 120000, 算式: { 结算金额: "＝２００００００×６％" } })).toMatchObject({ ok: true });
    const r = await 填(销售, { 算式: { 结算金额: "1+1" } });
    expect(r).toMatchObject({ ok: false });
  });
});

describe("补结算底价（存项目底价 action）带算式", () => {
  const 设好结算 = async () => { expect(await 填(财务, {})).toMatchObject({ ok: true }); };
  it("数和算式对上：存数，操作日志明细里有原式，摘要里没有", async () => {
    await 设好结算();
    const r = await 以(财务, () => 存项目底价(项目id, 60000, { 结算币种: "CNY", 底价: null, 底价币种: null }, "120000/2"));
    expect(r).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.entCommission.findUniqueOrThrow({ where: { projectId: 项目id } })).basePrice).toBe(60000);
    const 日志 = await prisma.auditLog.findMany({ where: { entity: "EntCommission", entityId: 项目id } });
    expect(日志).toHaveLength(1);
    expect(JSON.parse(日志[0].detail!).算式).toBe("120000/2");
    expect(日志[0].summary).not.toContain("120000/2");
  });
  it("对不上 / 算式有错：拒、库里没有底价", async () => {
    await 设好结算();
    for (const 式 of ["120000/3", "1/0", "5-10"]) {
      const r = await 以(财务, () => 存项目底价(项目id, 60000, { 结算币种: "CNY", 底价: null, 底价币种: null }, 式));
      expect(r, 式).toMatchObject({ ok: false });
    }
    expect(await prisma.entCommission.findUnique({ where: { projectId: 项目id } })).toBeNull();
  });
  it("不传算式：照旧", async () => {
    await 设好结算();
    expect(await 以(财务, () => 存项目底价(项目id, 60000, { 结算币种: "CNY", 底价: null, 底价币种: null }))).toMatchObject({ ok: true, 变了: true });
    const 日志 = await prisma.auditLog.findMany({ where: { entity: "EntCommission", entityId: 项目id } });
    expect(JSON.parse(日志[0].detail!)).not.toHaveProperty("算式");
  });
});
