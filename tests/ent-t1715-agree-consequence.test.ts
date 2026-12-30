/**
 * T-1715 同意合同变更的确认框取的那几句（读待办详情Action）：比已开的票少、比已收的少且提成已固定、没有后果、看不到项目的人不带数。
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
import { 看不全提示 } from "@/packs/finance/lib/board/change-guard";
import { 读待办详情Action } from "@/packs/finance/ui/invoicing/board/todo-detail-actions";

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

const 提示 = async (newAmount: number, u: 人 = 财务) => {
  const k = await prisma.entProjectContract.create({ data: { projectId: 项目id, amount: 10000, currency: "CNY" } });
  const c = await prisma.entContractChange.create({ data: { projectId: 项目id, contractId: k.id, kind: "改金额", oldAmount: 10000, oldCurrency: "CNY", newAmount, newCurrency: "CNY", reason: "编造原因", byUserId: 销售.id } });
  const r = await 读(u, "合同", c.id);
  if (!r?.ok) throw new Error(r?.error);
  return r.提示;
};
const 开票 = (amount: number) => prisma.entProjectInvoice.create({ data: { projectId: 项目id, amount, currency: "CNY" } });
const 收 = (amount: number) => prisma.entProjectPayment.create({ data: { projectId: 项目id, amount, currency: "CNY", paidAt: T0, createdAt: T0, userId: 销售.id, confirmedAt: T0, confirmedById: 财务.id } });

describe("同意前的提示", () => {
  it("改后比已开的票少：写少多少、要作废重开", async () => {
    await 开票(9000);
    expect(await 提示(8000)).toEqual([expect.stringMatching(/比已开的票少 .*1,000.*作废重开/)]);
  });
  it("比已收的少、提成已固定：各一句", async () => {
    await 收(9000);
    await prisma.entCommission.create({ data: { projectId: 项目id, fixedAt: T0 } });
    expect(await 提示(8000)).toEqual([expect.stringMatching(/多收了 .*要走退款/), expect.stringMatching(/^提成已经固定/)]);
  });
  it("没有后果：不带提示", async () => {
    expect(await 提示(12000)).toBeUndefined();
  });
  it("看不到项目的财务：只说看不全，不带数", async () => {
    const 外 = await 造人("fin2", "测试财务乙", "SALES", "sales");
    开票列表财务.add(外.id);
    await 开票(9000);
    expect(await 提示(8000, 外)).toEqual([看不全提示]);
  });
});
