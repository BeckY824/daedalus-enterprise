/**
 * T-0845：每人每月限额开着、那人本月已分满时，上级 / 系统管理员把「重复咨询待补建」指定给他也拦（同 T-0835 的判断和那句话），
 * 整笔不做、这一条还是待补建；换个人照样补成。限额关着、没设限额的人、指定给自己、回客户负责人名下（不是上级挑的人）不拦。
 * 数据全是编的，时钟固定。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 不设配额key, 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { 读未建线索, 未建键 } from "@/lib/enterprise/unbuilt-record";
import { 出口C建线索 } from "@/app/(app)/customers/repeat-inquiry-actions";
import { 补建待补建 } from "@/app/(app)/projects/attach/unbuilt-actions";

const 现在 = new Date(1_700_013_600_000);
const 满话 = (已分: number, 配额 = 已分) => `他这个月已经分了 ${已分} 条，配额 ${配额} 条，分满了：找他的上级调配额，或者分给别人`;
type 人 = { id: string; name: string };
let 总管: 人, 市场: 人, 上级: 人, 甲: 人, 乙: 人, 丙: 人, 渠道: string, 序 = 0;
async function 造人(key: string, bizRole: string, 补: { line?: string; managerId?: string } = {}): Promise<人> {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...补 } });
  return { id: u.id, name: u.name };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name }; 忘掉企业版范围(); };
const 设 = async (k: string, v: unknown) => { await setSetting(k, v); invalidateSettingsCache(); 忘掉企业版范围(); };
const 配额 = (u: 人, quota: number) => prisma.entLeadQuota.upsert({ where: { userId: u.id }, create: { userId: u.id, quota, setById: 总管.id }, update: { quota } });
/** 市场交一条、负责人甲暂停着：留一条待补建，回它的键 */
async function 留一条(): Promise<{ 键: string; 客户id: string }> {
  序 += 1;
  const 号 = `1390000${String(序).padStart(4, "0")}`;
  const c = await prisma.customer.create({ data: { name: `编的客户${序}`, phone: "", salesOwnerId: 甲.id, channelId: 渠道, attributionChannelId: 渠道, customerNo: 序 } });
  await prisma.contact.create({ data: { name: "王经理", phone: 号, isPrimary: true, customerId: c.id } });
  当(市场);
  expect(await 出口C建线索("手机号", 号, { type: "PHONE", content: "问新一期报价", occurredAt: `${北京日(现在)} 09:00` }, { 渠道, 对接人: { 撞上的: true } })).toMatchObject({ ok: true, 没建: true });
  const 行 = await prisma.entDupeHit.findFirstOrThrow({ where: { customerId: c.id, unbuilt: { not: null } } });
  return { 键: 未建键(行.id, 0), 客户id: c.id };
}
/** 会被写到的都数一遍 + 待补建原文：拦下来的要一字不差 */
const 照 = async () => ({
  数: [await prisma.project.count(), await prisma.entLeadAssign.count(), await prisma.followUp.count(), await prisma.contact.count(), await prisma.entNotice.count()],
  待补建: (await prisma.entDupeHit.findMany({ orderBy: { id: "asc" }, select: { id: true, unbuilt: true } })),
});
const 状态 = async (客户id: string) => 读未建线索((await prisma.entDupeHit.findFirstOrThrow({ where: { customerId: 客户id, unbuilt: { not: null } } })).unbuilt)[0].状态;
const 名下 = (u: 人) => prisma.entLeadAssign.count({ where: { toUserId: u.id } });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  await resetDb();
  清能力缓存();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序 = 0;
  总管 = await 造人("zong", "director");
  市场 = await 造人("shi", "channel_ops");
  上级 = await 造人("shangji", "sales_mgr", { line: "内贸" });
  甲 = await 造人("jia", "sales", { line: "内贸", managerId: 上级.id });
  乙 = await 造人("yi", "sales", { line: "内贸", managerId: 上级.id });
  丙 = await 造人("bing", "sales", { line: "内贸", managerId: 上级.id });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, { [总管.id]: "禁止", [甲.id]: "暂停" });
  渠道 = (await prisma.channel.create({ data: { name: "编的展会", channelOwnerId: 总管.id } })).id;
  await 设(不设配额key, false);
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); vi.useRealTimers(); 清能力缓存(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("待补建指定给本月已分满的人", () => {
  it.each(["上级", "系统管理员"])("%s：差 1 条满能指定；刚好满就拦，什么都没写、还是待补建；换个人补成", async (谁) => {
    const 点的人 = 谁 === "上级" ? 上级 : 总管;
    await 配额(乙, 1);
    const 一 = await 留一条(), 二 = await 留一条();
    当(点的人);
    expect(await 补建待补建(一.键, 乙.id)).toMatchObject({ ok: true });
    await 等通知推完();
    const 前 = await 照();
    expect(await 补建待补建(二.键, 乙.id)).toEqual({ ok: false, error: 满话(1) });
    expect(await 照()).toEqual(前);
    expect(await 状态(二.客户id)).toBe("待补建");
    expect(await 补建待补建(二.键, 丙.id)).toMatchObject({ ok: true });
    expect(await 状态(二.客户id)).toBe("已补建");
  });

  it("限额关着（「不设配额」开着、没存过、限额开关关、规则「线索分配」没开）：照样补成", async () => {
    await 配额(乙, 0);
    const 关法: (() => Promise<unknown>)[] = [
      () => 设(不设配额key, true),
      async () => { await prisma.setting.delete({ where: { key: 不设配额key } }); invalidateSettingsCache(); },
      async () => { await 设(不设配额key, false); await 写能力开关("lead-quota", false); invalidateSettingsCache(); },
      async () => { await 写能力开关("lead-quota", true); await 设(规则.线索分配.key, false); },
    ];
    for (const [i, 关] of 关法.entries()) {
      const c = await 留一条();
      await 关();
      当(上级);
      expect(await 补建待补建(c.键, 乙.id), `第 ${i + 1} 种`).toMatchObject({ ok: true });
    }
  });

  it("没设限额的人不拦；指定给自己不拦（同新建给自己），别人指定给他照拦", async () => {
    await 配额(上级, 0);
    const 一 = await 留一条(), 二 = await 留一条(), 三 = await 留一条();
    当(上级);
    expect(await 补建待补建(一.键, 丙.id)).toMatchObject({ ok: true });
    expect(await 补建待补建(二.键, 上级.id)).toMatchObject({ ok: true });
    当(总管);
    expect(await 补建待补建(三.键, 上级.id)).toEqual({ ok: false, error: 满话(1, 0) });
  });

  it("客户负责人又能接了：回他名下，不是上级挑的人，他满了也不拦（同出口 C 直接建）", async () => {
    await 配额(甲, 0);
    const c = await 留一条();
    await 设(自动分配不参与key, { [总管.id]: "禁止" });
    当(上级);
    expect(await 补建待补建(c.键)).toMatchObject({ ok: true });
    expect(await 名下(甲)).toBe(1);
  });

  it("只剩 1 个名额、两人同时把两条指定给他：只进一条，另一条还是待补建", async () => {
    await 配额(乙, 1);
    const 一 = await 留一条(), 二 = await 留一条();
    当(上级);
    const 甲点 = 补建待补建(一.键, 乙.id);
    当(总管);
    const 两 = await Promise.all([甲点, 补建待补建(二.键, 乙.id)]);
    expect(两.filter((x) => x.ok)).toHaveLength(1);
    expect(两.find((x) => !x.ok)).toEqual({ ok: false, error: 满话(1) });
    expect(await 名下(乙)).toBe(1);
    expect([await 状态(一.客户id), await 状态(二.客户id)].sort()).toEqual(["已补建", "待补建"].sort());
  });
});
