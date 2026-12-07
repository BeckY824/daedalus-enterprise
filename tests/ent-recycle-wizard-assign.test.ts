/**
 * 回收次数满额暂停接收（E-926 / E-928）：建档向导把项目交给别人、市场成员新建客户指定分配，暂停者要挡；指定给未暂停同事放行。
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
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 建档向导, type 建档向导输入 } from "@/app/(app)/projects/actions";
import { 存回收上限, 记回收, 月起点, 暂停接收话 } from "@/lib/enterprise/recycle-cap";

afterAll(() => prisma.$disconnect());

const 日 = 24 * 3600 * 1000;
const 基 = 月起点(new Date()).getTime() + 10 * 日;
let 老板: string, 市场: string, 暂停者: string, 同事: string, 号 = 0;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, name: id }; };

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
  市场 = await 人("mkt", "marketing_mgr");
  暂停者 = await 人("paused", "sales", "内贸");
  同事 = await 人("mate", "sales", "内贸");
  await setSetting(规则.线索分配.key, true);
  await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, new Date(基 - 5 * 日));
  await 记回收(暂停者, "超时", "o1", new Date(基 - 1 * 日));
  当(老板);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 向导 = async (负责人: string) => {
  号++;
  const 渠道 = (await prisma.channel.findFirst({ where: { name: "小红" } })) ?? (await prisma.channel.create({ data: { name: "小红", channelOwnerId: 老板 } }));
  return 建档向导({
    客户: {
      name: `向导客户${号}`, phone: `1380000${String(号).padStart(4, "0")}`, school: null, grade: null, major: null,
      followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
      salesOwnerId: 老板, channelId: 渠道.id, referrerCustomerId: null, touchpoint: "公司资源",
    },
    联系人: { name: "王经理", position: "采购", phone: "" },
    项目: { name: "一期改造", ownerId: 负责人, 业务线: "内贸", amount: 1000, currency: "CNY" },
    跟进: { type: "PHONE", content: "电话聊了需求", occurredAt: new Date(基 - 3 * 日 + 8 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " "), 节点: "潜客培育" },
  } as unknown as 建档向导输入);
};
const 计数 = async () => ({ 客户: await prisma.customer.count(), 项目: await prisma.project.count() });

describe("建档向导：项目负责人选别人", () => {
  it("指定给暂停者：被拒，客户、项目都是 0", async () => {
    const r = await 向导(暂停者);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toBe(暂停接收话("paused"));
    expect(await 计数()).toEqual({ 客户: 0, 项目: 0 });
  });
  it("指定给未暂停同事：放行", async () => {
    const r = await 向导(同事);
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    expect(await 计数()).toEqual({ 客户: 1, 项目: 1 });
  });
});

describe("市场成员新建客户：指定分配", () => {
  const 建 = (负责人: string) => {
    号++;
    return saveCustomer({
      name: `新客户${号}`, phone: `1370000${String(号).padStart(4, "0")}`, school: null, grade: null, major: null,
      followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
      salesOwnerId: 负责人, channelId: null, referrerCustomerId: null, 企业资料: { bizLine: "内贸" }, 项目分配: { 分配方式: 0 },
    } as Parameters<typeof saveCustomer>[0]);
  };
  it("指定给暂停者：被拒，什么都没建", async () => {
    当(市场);
    const r = await 建(暂停者);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toBe(暂停接收话("paused"));
    expect(await 计数()).toEqual({ 客户: 0, 项目: 0 });
  });
  it("指定给未暂停同事：放行", async () => {
    当(市场);
    const r = await 建(同事);
    expect(r.ok, r.ok ? "" : (r as { error: string }).error).toBe(true);
    expect(await prisma.customer.count({ where: { salesOwnerId: 同事 } })).toBe(1);
  });
});
