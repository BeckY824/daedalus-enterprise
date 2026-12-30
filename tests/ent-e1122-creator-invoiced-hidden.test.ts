/**
 * E-1122（Even 选 A）：项目创建人只读打开自己建的项目，开票状态和金额同类，不显示。
 * 服务端不下发（已开票 / 开票人 / 开票时间 / 变更记录 / 金额待核），界面再按 钱不给 不渲染；负责人照常；customerName 为 null 也一样。
 */
import { readFileSync } from "node:fs";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";

let 创建人: string, 负责人: string, 项目id: string, 无名项目id: string;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  const 造 = async (n: string, bizRole: string) => {
    const u = await prisma.user.create({ data: { email: n, name: n, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole } });
    return u.id;
  };
  创建人 = await 造("chan", "channel_ops");
  负责人 = await 造("owner", "sales");
  const c = await prisma.customer.create({ data: { name: "客户甲", phone: "13800001111", salesOwnerId: 负责人 } });
  const 建 = (名: string, 客户: string) => prisma.project.create({ data: { name: 名, customerId: 客户, ownerId: 负责人, creatorId: 创建人, phase: "订单", node: "合同签订", invoiced: true, invoicedAt: new Date(0), invoicedById: 负责人, amountPending: true } as never });
  项目id = (await 建("开票项目", c.id)).id;
  const c2 = await prisma.customer.create({ data: { name: "", phone: "13800002222", salesOwnerId: 负责人 } });
  无名项目id = (await 建("无名客户项目", c2.id)).id;
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 读 = async (谁: string, id: string) => {
  mocks.user = { ...mocks.user, id: 谁 };
  const r = await 以谁的身份(谁, () => 读项目详情(mocks.user as never, id));
  if (r.种 !== "有") throw new Error(`读不到：${r.种}`);
  return r.props.p;
};

describe("E-1122 创建人只读：不下发开票状态", () => {
  it.each([["有客户名", () => 项目id], ["客户名为空", () => 无名项目id]])("创建人读（%s）：已开票 / 金额待核 / 记录都不在下发数据里", async (_n, 取) => {
    const p = await 读(创建人, 取());
    expect(p.钱不给).toBe(true);
    expect(p.已开票).toBeUndefined();
    expect(p.金额待核).toBeUndefined();
    const 串 = JSON.stringify(p);
    for (const k of ["已开票", "取消已开票", "invoiced", "金额待核"]) expect(串).not.toContain(k);
  });
  it("负责人读：已开票照给（对照）", async () => {
    const p = await 读(负责人, 项目id);
    expect(p.已开票?.勾了).toBe(true);
    expect(p.金额待核?.待核).toBe(true);
    expect(p.钱不给).toBeUndefined();
  });
  it("界面：开票区只在没有 钱不给 时渲染", () => {
    const src = readFileSync("src/app/(app)/projects/[id]/ProjectDetail.tsx", "utf8");
    // 1217A-179：已开票一行搬进 ProjectAmountCard.tsx；详情页关着时只调它
    const 卡 = readFileSync("src/packs/finance/ui/projects/id/ProjectAmountCard.tsx", "utf8");
    expect(卡).toMatch(/if \(!p\.已开票 \|\| p\.钱不给\) return null;/);
    expect(src).toContain("已开票行(金额格)");
  });
});

describe("结算那几格：创建人只读视图一个都不下发（页面源数据里也没有）", () => {
  it("财务管理开着、项目已确认结算并有底价：创建人读 = 没有结算块、串里找不到结算金额 / 币种 / 状态 / 已开票金额 / 底价 / 开票%；负责人读照常有", async () => {
    await prisma.project.update({ where: { id: 项目id }, data: { settleAmount: 424242, settleCurrency: "JPY", settleStatus: "已确认", invoicedAmount: 535353, settleSource: "财务填", settleById: 负责人, settleConfirmedById: 负责人, settleConfirmedAt: new Date(1_750_000_000_000), settleAt: new Date(1_750_000_000_000) } });
    await prisma.entCommission.create({ data: { projectId: 项目id, basePrice: 646464, basePriceCurrency: "JPY" } });
    await 写能力开关("finance-mgmt", true);
    invalidateSettingsCache();
    try {
      const p = (await 读(创建人, 项目id)) as unknown as Record<string, unknown>;
      expect(p.结算).toBeUndefined();
      const 串 = JSON.stringify(p);
      expect(串).not.toMatch(/424242|535353|646464|JPY|已确认|settleAmount|invoicedAmount/);
      const 负 = (await 读(负责人, 项目id)) as unknown as Record<string, unknown>;
      expect(JSON.stringify(负.结算 ?? null)).toMatch(/424242/);
    } finally {
      await 写能力开关("finance-mgmt", false);
      invalidateSettingsCache();
    }
  });
});
