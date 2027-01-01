/**
 * T-1736：自己刚退回公海的客户，冷却期内按名字新建，说清哪天能领，不再叫他去公海领（公海列表对本人也不显示）。
 * 数据全是编的；时钟固定注入，日期都从它推。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
const 开关 = vi.hoisted(() => ({ 公海: true }));
vi.mock("@/lib/capability", async (原) => {
  const m = await 原<typeof import("@/lib/capability")>();
  return { ...m, 能力: (k: Parameters<typeof m.能力>[0]) => (k === "customer-pool" && !开关.公海 ? false : m.能力(k)) };
});

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 客户名查重, 名撞说法 } from "@/lib/enterprise/dupe-ledger";
import { 冷却设置键 } from "@/lib/enterprise/return-cooldown";
import { beijingDay } from "@/lib/business-clock";
import PoolSameNameEntry from "@/app/(app)/projects/new/PoolSameNameEntry";

const 名 = "编的冷却客户甲";
const 一天 = 86400000;
const 造人 = async (id: string, line: string) => {
  await prisma.user.create({ data: { id, email: `${id}@x.test`, name: id, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: id, bizRole: "sales", line } });
};
const 现在 = new Date(1_700_020_000_000); // 注入的固定时钟
const 天前 = (n: number) => new Date(现在.getTime() - n * 一天);
const 起领 = (退回: Date, 天 = 90) => {
  const [, 月, 日] = beijingDay(new Date(退回.getTime() + 天 * 一天)).split("-").map(Number);
  return `${月} 月 ${日} 日起可以领`;
};
type 造 = { name?: string; school?: string; 退回人?: string; 操作人?: string; at?: Date; bizLine?: string; createdAt?: Date };
/** 一位公海里的客户；给了 退回人 就留一笔从他手里进公海的痕 */
async function 公海客户({ name = 名, school, 退回人, 操作人 = 退回人, at = 天前(10), bizLine = "内贸", createdAt }: 造 = {}) {
  const c = await prisma.customer.create({ data: { name, school, phone: "", salesOwnerId: "ns2", bizLine, createdAt } });
  await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
  if (退回人) await prisma.customerOwnerLog.create({ data: { customerId: c.id, userId: 操作人!, fromOwnerId: 退回人, kind: "pool-release", reason: "手动", at } });
  return c;
}
const 查 = async (公司?: string) => (await 客户名查重("ns1", null, 公司 ? "" : 名, 公司 ?? null))!;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  开关.公海 = true;
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting(规则.按组织看客户.key, true);
  await 造人("ns1", "内贸");
  await 造人("ns2", "内贸");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("公海同名：本人还在冷却期", () => {
  it("本人退回、没满天数：说是自己退的、哪天能领，不摆领取键", async () => {
    const c = await 公海客户({ 退回人: "ns1" });
    const r = await 查();
    expect(r).toMatchObject({ 公海同名: { 种: "冷却中", 客户id: c.id } });
    expect(名撞说法(r)).toBe(`公海里已有同名的客户「${名}」，不能新建：这位是你退回的，${起领(天前(10))}`);
    const 结论 = (r as { 公海同名: Parameters<typeof PoolSameNameEntry>[0]["结论"] }).公海同名;
    expect(renderToStaticMarkup(createElement(PoolSameNameEntry, { 结论, 名, 公司: "", 渠道: null, 触点: null, 附件们: [] }))).toBe("");
  });
  it("系统收回、上级代放：照实际说", async () => {
    await 公海客户({ 退回人: "ns1", 操作人: "system" });
    expect(名撞说法(await 查())).toContain("这位是系统从你名下收回的，");
    await prisma.customerOwnerLog.updateMany({ data: { userId: "ns2" } });
    expect(名撞说法(await 查())).toContain("这位是从你名下收回的，");
  });
  it("冷却天数永久：不给日子", async () => {
    await setSetting(冷却设置键, { 冷却天数: null });
    await 公海客户({ 退回人: "ns1" });
    expect(名撞说法(await 查())).toMatch(/这位是你退回的，不能再领回来$/);
  });
  it("满了天数：照旧去公海领取", async () => {
    await 公海客户({ 退回人: "ns1", at: 天前(90) });
    const r = await 查();
    expect(r).toMatchObject({ 公海同名: { 种: "可领" } });
    expect(名撞说法(r)).toContain("请到公海领取它");
  });
  it("同事退回的：照旧，不提谁退的", async () => {
    await 公海客户({ 退回人: "ns2" });
    const 话 = 名撞说法(await 查());
    expect(话).toContain("请到公海领取它");
    expect(话).not.toMatch(/退回|收回|ns2/);
  });
  it("同名两位，一位冷却中一位能领：指能领的那位", async () => {
    await 公海客户({ 退回人: "ns1", createdAt: 天前(200) });
    const 能 = await 公海客户({ createdAt: 天前(100) });
    expect(await 查()).toMatchObject({ 公海同名: { 种: "可领", 客户id: 能.id } });
  });
  it("按公司名撞上：一样的话", async () => {
    await 公海客户({ name: "编的别名客户", school: "编的单位有限公司", 退回人: "ns1" });
    expect(名撞说法(await 查("编的单位有限公司"))).toBe(`公海里已有同公司的客户「编的别名客户」，不能新建：这位是你退回的，${起领(天前(10))}`);
  });
  it("别线公海：照旧不带名字", async () => {
    await setSetting(公海按线开关key, true);
    invalidateSettingsCache();
    await 公海客户({ 退回人: "ns1", bizLine: "外贸" });
    expect(await 查()).toMatchObject({ 公海同名: { 种: "别线", 客户名: null, 客户id: null } });
  });
  it("公海能力没开：和改前一样", async () => {
    开关.公海 = false;
    await 公海客户({ 退回人: "ns1" });
    expect(await 查()).toMatchObject({ 公海同名: { 种: "可领" } });
  });
});
