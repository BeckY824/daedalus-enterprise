/**
 * E-679 阶段 3：公海页「最后一条跟进时间」筛选（follow 快选档 / followFrom、followTo 自定义北京日）。
 * 读 Customer.lastFollowAt；和属性、快捷、回避、关键词、来源、显示历史导入叠加；空值只归「从没跟进」。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读公海页 } from "@/lib/enterprise/unified-pool-db";
import { 测试里开公海分组缓存 } from "@/lib/enterprise/pool-count-cache";
import { dayjs } from "@/lib/utils";
import { 读公海页筛 } from "@/app/(app)/pool/filters";

const 前 = new Date("2026-11-14T00:00:00Z");
const 标 = new Date("2026-12-10T00:00:00Z"); // historyHideAt
let 老板: { id: string; name: string; role: string };
let 序 = 0;

async function 公海客户(补: { lastFollowAt?: Date | null; name?: string } = {}) {
  序++;
  const id = (await prisma.customer.create({ data: { name: 补.name ?? `客户${序}`, phone: "", salesOwnerId: 老板.id, lastFollowAt: 补.lastFollowAt === undefined ? 前 : 补.lastFollowAt } })).id;
  await raw.customerPool.create({ data: { customerId: id, userId: null, reason: "手动", at: 前 } });
  return id;
}
async function 项目(customerId: string, 补: Record<string, unknown> = {}) {
  return (await raw.project.create({ data: { name: `项目${++序}`, customerId, ownerId: 老板.id, creatorId: 老板.id, pooledAt: 前, historyHideAt: 标, ...补 } })).id;
}
const 读 = async (sp: Record<string, string> = {}, 页大 = 50) => (await 读公海页(老板, sp, 1, 页大, undefined, {})) as Awaited<ReturnType<typeof 读公海页>> & { 隐藏历史数: number };
const 客户们 = (页: Awaited<ReturnType<typeof 读>>) => 页.行.map((r) => r.customerId).sort();

beforeEach(async () => {
  // E-978 冷却按进公海时刻算：固定「现在」= 种子时刻后几天，别随真实时间滑出 90 天
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(标.getTime() + 2 * 86400000));
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const u = await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } });
  老板 = { id: u.id, name: u.name, role: "ADMIN" };
  mocks.user = { ...mocks.user, id: u.id };
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  await setSetting("business", { projectMode: true });
});
afterEach(() => {
  vi.useRealTimers();
  测试里开公海分组缓存(false);
  vi.unstubAllEnvs();
  忘掉企业版范围();
});


/** 今天往前 n 个北京日的中午 */
const 天前 = (n: number) => dayjs().startOf("day").subtract(n, "day").add(12, "hour").toDate();
async function 带跟进(天: number | null, 补: { name?: string } = {}) {
  return 公海客户({ lastFollowAt: 天 === null ? null : 天前(天), ...补 });
}

describe("快选档", () => {
  it("7/30/90 天内、超过 90 / 半年没动、从没跟进：边界在北京日零点，空值只在「从没跟进」", async () => {
    const d0 = await 带跟进(0), d6 = await 带跟进(6), d7 = await 带跟进(7), d29 = await 带跟进(29), d30 = await 带跟进(30);
    const d89 = await 带跟进(89), d90 = await 带跟进(90), d179 = await 带跟进(179), d180 = await 带跟进(180), 空 = await 带跟进(null);
    const 档 = async (follow: string) => 客户们(await 读({ 跟进档: follow }));
    expect(await 档("7")).toEqual([d0, d6].sort());
    expect(await 档("30")).toEqual([d0, d6, d7, d29].sort());
    expect(await 档("90")).toEqual([d0, d6, d7, d29, d30, d89].sort());
    expect(await 档("over90")).toEqual([d90, d179, d180].sort());
    expect(await 档("over180")).toEqual([d180]);
    expect(await 档("none")).toEqual([空]);
    expect((await 读({ 跟进档: "7" })).总数).toBe(2);
    expect((await 读()).总数).toBe(10);
  });

  it("档名认不出当没筛；快选优先于自定义日期", async () => {
    const a = await 带跟进(1), b = await 带跟进(60);
    expect(客户们(await 读({ 跟进档: "abc" }))).toEqual([a, b].sort());
    const 日 = dayjs(天前(60)).format("YYYY-MM-DD");
    expect(客户们(await 读({ 跟进档: "7", 跟进起: 日, 跟进止: 日 }))).toEqual([a]);
  });
});

describe("自定义起止日（北京日，两头都算）", () => {
  it("起止当天含；只填一头不限另一头；空值不进", async () => {
    const x = await 公海客户({ lastFollowAt: new Date("2026-03-10T00:00:00+08:00") });
    const y = await 公海客户({ lastFollowAt: new Date("2026-03-10T23:59:59+08:00") });
    const z = await 公海客户({ lastFollowAt: new Date("2026-03-11T00:00:00+08:00") });
    const w = await 公海客户({ lastFollowAt: new Date("2026-03-09T23:59:59+08:00") });
    await 公海客户({ lastFollowAt: null });
    expect(客户们(await 读({ 跟进起: "2026-03-10", 跟进止: "2026-03-10" }))).toEqual([x, y].sort());
    expect(客户们(await 读({ 跟进起: "2026-03-10" }))).toEqual([x, y, z].sort());
    expect(客户们(await 读({ 跟进止: "2026-03-09" }))).toEqual([w]);
    expect(客户们(await 读({ 跟进起: "2026-03-11", 跟进止: "2026-03-10" }))).toEqual([x, y, z].sort()); // 倒过来对调
    expect(客户们(await 读({ 跟进起: "乱写" }))).toHaveLength(5);
  });
});

describe("和别的条件叠加", () => {
  it("来源、关键词、显示历史导入、快捷都是 AND；已隐藏 N 位按同一套筛选", async () => {
    const ch = await raw.channel.create({ data: { name: "渠道甲", channelOwnerId: 老板.id } });
    const a = await 带跟进(2, { name: "甲公司" }); await raw.customer.update({ where: { id: a }, data: { channelId: ch.id } });
    await 带跟进(2, { name: "乙公司" });
    const c = await 带跟进(100, { name: "甲二公司" }); await raw.customer.update({ where: { id: c }, data: { channelId: ch.id } });
    expect(客户们(await 读({ 跟进档: "7", 来源: ch.id }))).toEqual([a]);
    expect(客户们(await 读({ 跟进档: "7", keyword: "甲" }))).toEqual([a]);
    expect(客户们(await 读({ 跟进档: "7", 快捷: "首次退回" }))).toEqual([]);
    // 隐藏：d 近 2 天有跟进所以不被隐藏判定，用 lastFollowAt 早于标记的历史客户
    const h = await 公海客户({ lastFollowAt: new Date("2026-01-05T00:00:00Z") }); await 项目(h);
    expect((await 读({ 跟进档: "over90" })).隐藏历史数).toBe(1);
    expect(客户们(await 读({ 跟进档: "over90" }))).toEqual([c].sort());
    expect(客户们(await 读({ 跟进档: "over90", 显示历史导入: "1" }))).toEqual([c, h].sort());
    expect((await 读({ 跟进档: "7" })).隐藏历史数).toBe(0);
  });

  it("缓存开着：不同跟进条件数不串；筛选后库里有仍按真数", async () => {
    测试里开公海分组缓存(true);
    await 带跟进(1); await 带跟进(100);
    const 一 = await 读({ 跟进档: "7" }), 二 = await 读({ 跟进档: "over90" }), 全 = await 读();
    expect([一.总数, 二.总数, 全.总数]).toEqual([1, 1, 2]);
    const 空 = await 读({ 跟进档: "none" });
    expect(空.总数).toBe(0);
    expect(空.库里有).toBe(true);
  });
});

describe("地址栏读成筛选（filters.ts）", () => {
  it("follow 认档名，followFrom / followTo 认日期，写错当没筛", () => {
    const f = 读公海页筛({ follow: "over90", followFrom: "2026-03-01", followTo: "2026-03-31" });
    expect([f.follow, f.followFrom, f.followTo]).toEqual(["over90", "2026-03-01", "2026-03-31"]);
    const g = 读公海页筛({ follow: "x", followFrom: "3月", followTo: "2026-13-40" });
    expect([g.follow, g.followFrom, g.followTo]).toEqual(["", "", ""]);
  });
});
