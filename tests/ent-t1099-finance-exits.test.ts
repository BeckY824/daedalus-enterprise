/**
 * T-1099：财务新页面的名字打码出口。用兼教练的放行名单（只放行甲客户）：认错客户（拿项目号、批次号当客户号）时甲、乙判得一样，会红。
 * 发货待办页反过来钉住给全名（发货要照着寄）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string }, 放行: null as null | string }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Error(`redirect:${u}`); }, notFound: () => { throw new Error("notFound"); } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user, 岗位登录人: async () => null }));
vi.mock("next-auth", () => ({ default: () => ({ handlers: {}, signIn: () => {}, signOut: () => {}, auth: async () => (mocks.user ? { user: mocks.user } : null) }) }));
vi.mock("@/lib/enterprise/phone-mask", async (orig) => {
  const o = await orig<typeof import("@/lib/enterprise/phone-mask")>();
  return { ...o, 兼教练放行号码: async (id?: string) => (mocks.放行 ? ({ 客户: (c: string) => c === mocks.放行 } as unknown as Awaited<ReturnType<typeof o.兼教练放行号码>>) : o.兼教练放行号码(id)) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 读开票页 } from "@/packs/finance/lib/invoice-list";
import { 开通前可点的单 } from "@/packs/finance/lib/board/pre-shipped-list";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 记启用时间 } from "@/packs/finance/lib/board/settings";
import { 权限组织 } from "@/lib/enterprise/org";
import * as 动 from "@/packs/finance/ui/projects/id/finance/platform-actions";
import ShippingPage from "@/app/(app)/shipping/page";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 财务: 人, 生产: 人, 甲: { 客: string; 单: string }, 乙: { 客: string; 单: string };
const T0 = 1_900_000_000_000;
const 名甲 = "编造甲 13912345678", 名乙 = "编造乙 13712345678";

const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 以 = async <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; try { return await 以谁的身份(u.id, fn); } finally { mocks.user = { ...管 }; } };
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); };
const 造单 = async (名: string, 阶段: { phase: string; node: string }) => {
  const 客 = (await prisma.customer.create({ data: { name: 名, phone: `138${String(Math.floor(名.charCodeAt(2))).padStart(8, "0")}`, salesOwnerId: 销售.id } })).id;
  const 单 = (await prisma.project.create({ data: { name: `${名} 项目`, customerId: 客, ownerId: 销售.id, creatorId: 销售.id, currency: "CNY", contractAmount: 100, contractCurrency: "CNY", ...阶段 } })).id;
  return { 客, 单 };
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(T0);
  await resetDb(); 刷(); mocks.user = null; mocks.放行 = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "ADMIN", "director");
  销售 = await 造人("s1", "SALES", "sales");
  财务 = await 造人("fin", "SALES", "admin");
  生产 = await 造人("pd", "SALES", "sales");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await setSetting(指定人键, { 生产: [生产.id], 财务: [财务.id] });
  for (const k of ["finance-mgmt", "finance-board", "finance-proof", "invoice-by-amount"] as const) await 写能力开关(k, true);
  刷(); await 载入能力开关();
  await 记启用时间(new Date(T0 - 86_400_000));
  甲 = await 造单(名甲, { phase: "订单", node: "生产备货" });
  乙 = await 造单(名乙, { phase: "订单", node: "生产备货" });
  刷(); await 载入能力开关(); 忘掉企业版范围(); mocks.user = { ...管 };
});
afterEach(() => { vi.useRealTimers(); 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

const 号们 = /13912345678|13712345678/;
/** 甲放行给全名，乙打码 */
const 对 = (甲字: string, 乙字: string) => {
  expect(甲字).toContain("13912345678");
  expect(乙字).toContain("****");
  expect(乙字).not.toMatch(号们);
};

describe("财务新页面名字打码", () => {
  it("平台总账动作：进了批和没进批的订单行都按项目查到客户再判", async () => {
    // 平台单要打开后建的新单（beforeEach 那两张按库默认时刻算老单）
    for (const x of [甲, 乙]) {
      x.单 = (await prisma.project.create({ data: { name: `${x === 甲 ? 名甲 : 名乙} 新单`, customerId: x.客, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同", createdAt: new Date(T0) } })).id;
      忘掉企业版范围();
      for (const r of [await 以(销售, () => 动.标平台单Action(x.单, true)), await 以(销售, () => 动.填订单金额Action(x.单, { amount: 10, currency: "CNY" }))]) expect(r).toMatchObject({ ok: true });
    }
    mocks.放行 = null;
    const 读 = async () => (await 以(财务, () => 动.读平台总账Action()))!;
    mocks.放行 = 甲.客;
    let 账 = await 读();
    const 找 = (行: { projectId: string; name: string }[], id: string) => 行.find((x) => x.projectId === id)!.name;
    对(找(账.没进批次, 甲.单), 找(账.没进批次, 乙.单));
    expect(await 以(财务, () => 动.建批次Action({ platform: "编造平台甲", currency: "CNY", projectIds: [甲.单, 乙.单] }))).toMatchObject({ ok: true });
    账 = await 读();
    对(找(账.批次[0].订单, 甲.单), 找(账.批次[0].订单, 乙.单));
  });

  it("开票页签：订单号、客户名按行上的客户打", async () => {
    mocks.放行 = 甲.客;
    const r = await 以(财务, () => 读开票页(财务, {}));
    if (!r.ok) throw new Error(r.error);
    const 页 = await 以(财务, async () => (await 名字打码器(财务.id)).深({ 行: r.行 }));
    const 行 = (id: string) => 页.行.find((x) => x.id === id)!;
    对(行(甲.单).订单号, 行(乙.单).订单号);
    对(行(甲.单).客户, 行(乙.单).客户);
  });

  it("开通前已发货页：项目名、客户名按客户打", async () => {
    mocks.放行 = 甲.客;
    const 单们 = await 以(销售, async () => 开通前可点的单(销售, await 权限组织()));
    const 行 = (id: string) => 单们.find((x) => x.id === id)!;
    对(行(甲.单).项目, 行(乙.单).项目);
    对(行(甲.单).客户!, 行(乙.单).客户!);
  });

  it("开票卡的付款方下拉打码", async () => {
    mocks.放行 = 甲.客;
    const 出 = await 以(财务, async () => (await 名字打码器(财务.id)).深({ customerId: 乙.客, 付款方们: ["编造代付 13712345678"] }));
    expect(出.付款方们[0]).toContain("****");
  });

  it("发货待办页给全名（发货要照着寄）", async () => {
    await prisma.entShipment.create({ data: { projectId: 乙.单, status: "待发运", method: "叫车", content: "设备一套", address: "编造地址", receiverName: 名乙, requestedById: 销售.id, requestedAt: new Date(T0) } });
    mocks.放行 = 甲.客;
    const 字 = JSON.stringify(await 以(生产, ShippingPage));
    expect(字).toContain(名乙);
    expect(字).not.toContain("****");
  });
});
