/**
 * 回收次数满额暂停接收（Even E-926）：新建客户时负责人选了别人也是「接收」，暂停者要挡；给自己新建不受影响。
 * 时钟注入：只伪造 Date，基准 = 本北京月月初 + 10 日，期望值跟着输入时刻算，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 存回收上限, 记回收, 月起点, 暂停接收话 } from "@/lib/enterprise/recycle-cap";

afterAll(() => prisma.$disconnect());

const 日 = 24 * 3600 * 1000;
const 基 = 月起点(new Date()).getTime() + 10 * 日;
let 老板: string, 暂停者: string, 同事: string, 号 = 0;

const 新建 = (负责人: string) => {
  号++;
  return saveCustomer({
    name: `新客户${号}`, phone: `1390000${String(号).padStart(4, "0")}`, school: null, grade: null, major: null,
    followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
    salesOwnerId: 负责人, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" },
  } as Parameters<typeof saveCustomer>[0]);
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(基));
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  号 = 0;
  const 人 = async (email: string, bizRole: string, line: string | null = null) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    return id;
  };
  老板 = await 人("boss", "director");
  暂停者 = await 人("paused", "sales", "内贸");
  同事 = await 人("mate", "sales", "内贸");
  await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, new Date(基 - 5 * 日));
  await 记回收(暂停者, "超时", "o1", new Date(基 - 1 * 日));
  mocks.user = { ...mocks.user, id: 老板, name: "boss" };
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("新建客户选负责人：回收暂停", () => {
  it("给暂停者建：被拒、文案同暂停接收话，什么都没建", async () => {
    const r = await 新建(暂停者);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("回收次数已满");
    expect((r as { error: string }).error).toBe(暂停接收话("paused"));
    expect(await prisma.customer.count()).toBe(0);
  });
  it("给未暂停的同事放行", async () => {
    const r = await 新建(同事);
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    expect(await prisma.customer.count({ where: { salesOwnerId: 同事 } })).toBe(1);
  });
  it("暂停者给自己新建不挡", async () => {
    mocks.user = { ...mocks.user, id: 暂停者, name: "paused" };
    const r = await 新建(暂停者);
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    expect(await prisma.customer.count({ where: { salesOwnerId: 暂停者 } })).toBe(1);
  });
});
