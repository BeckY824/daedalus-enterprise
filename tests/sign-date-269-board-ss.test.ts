/**
 * 269-2：项目页「本月赢单」说明跟名单走：名单按 sp.ss 决定截不截，暂按 / 没算 / 链接同样按 sp.ss。固定年份、不依赖今天。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 数没填签约两类 } from "@/lib/project/home-cards-db";
import { 统计起算key } from "@/lib/enterprise/stats-start-pure";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: string | null };
let 管: 人, 甲: 人, 客户: string;
const 日 = (s: string) => new Date(`${s}T00:00:00+08:00`);
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 造人 = async (key: string, name: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 建 = async (name: string, createdAt: string) =>
  (await prisma.project.create({ data: { name, customerId: 客户, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", amount: 100, currency: "CNY", createdAt: 日(createdAt) } as never })).id;
const 留痕 = (projectId: string) => prisma.projectNodeLog.create({ data: { projectId, userId: 甲.id, kind: "node", fromPhase: "商机", fromNode: "首款到账", toPhase: "订单", toNode: "生产备货", at: 日("2001-05-10") } });
const 顶条 = async (sp: Record<string, string>) => {
  const { 项目页 } = await import("@/app/(app)/projects/board-page");
  const el = (await 以(管, () => 项目页(管 as never, { f: "month-won", ...sp } as never))) as { props: { 顶条?: { props?: { n?: number; 暂按?: number; 链接?: { ss?: boolean } } } | null } };
  return el.props.顶条?.props ?? null;
};

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director"); 甲 = await 造人("s1", "测试销售甲", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  客户 = (await prisma.customer.create({ data: { name: "编造客户", phone: "13900000008", salesOwnerId: 甲.id } })).id;
  await setSetting(统计起算key, "2001-05-01"); invalidateSettingsCache();
  await 留痕(await 建("起算前留痕没填", "2001-04-01"));
  await 留痕(await 建("起算后留痕没填", "2001-05-02"));
  await 建("起算前老订单没填", "2001-04-02");
  await 建("起算后老订单没填", "2001-05-03");
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("269-2 本月赢单说明跟 sp.ss", () => {
  it("暂按：不带 ss = 2、带 ss = 1（用固定「本月」）", async () => {
    const 本月 = 日("2001-05-15");
    expect((await 以(管, () => 数没填签约两类(管, { 本月赢单: 本月, 按起算: false }))).暂按).toBe(2);
    expect((await 以(管, () => 数没填签约两类(管, { 本月赢单: 本月, 按起算: true }))).暂按).toBe(1);
  });
  it("没算和链接：不带 ss = 2、不带 ss 链接；带 ss=1 = 1、链接带 ss；条数 = 按链接读出的名单", async () => {
    const { 读项目列表 } = await import("@/lib/project/list");
    const 无 = await 顶条({});
    expect(无?.n).toBe(2);
    expect(无?.链接?.ss).toBeUndefined();
    expect((await 以(管, () => 读项目列表(管 as never, { f: "no-sign-date" } as never))).行.length).toBe(2);
    const 有 = await 顶条({ ss: "1" });
    expect(有?.n).toBe(1);
    expect(有?.链接?.ss).toBe(true);
    expect((await 以(管, () => 读项目列表(管 as never, { f: "no-sign-date", ss: "1" } as never))).行.length).toBe(1);
  });
});
