/**
 * 客户三态 · 驻场暂缓（E-671 / E-675）阶段 1：存储与算法。
 *   - 纯函数：暂缓期间不计时（原因「驻场暂缓」）；撤销 / 到期后基准日加上暂缓天数；暂缓期间有沟通从那天起重算
 *   - 落库：暂缓中不进沉睡、撤销后接着走、暂缓中有沟通照常归零、30 天到期自动恢复并提醒、只限一位、只有系统管理员能设、操作日志
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 读组织 } from "@/lib/enterprise/org";
import { 三态夜扫, 收三态客户 } from "@/lib/enterprise/tri-state-db";
import { 算三态, 驻场暂缓顺延天, 加天, type 三态事实 } from "@/lib/enterprise/tri-state";
import { 开驻场暂缓, 撤驻场暂缓, 续驻场暂缓, 读驻场暂缓, 现在暂缓中 } from "@/lib/enterprise/tri-state-onsite";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { beijingDay } from "@/lib/business-clock";

const 事实 = (改: Partial<三态事实> = {}): 三态事实 => ({
  有负责人: true, 在公海: false, 已删: false, 无效: false, 负责人是市场: false,
  最近沟通日: null, 最近推进日: null, 导入完成日: null, 系统起算日: "2026-01-01", 项目们: [], 成交成立日: null,
  推后们: [], 换负责人们: [], 本轮待回收提醒次数: 0, 本轮最近待回收提醒日: null, 本轮进入沉睡提醒日: null, ...改,
});
const 规则 = 默认三态规则;

describe("驻场暂缓 · 纯函数", () => {
  it("暂缓中：不计时，原因驻场暂缓；没打的照常计时", () => {
    expect(算三态(事实({ 驻场暂缓中: true }), 规则, "2026-12-01")).toMatchObject({ 计时: false, 原因: "驻场暂缓" });
    expect(算三态(事实(), 规则, "2026-12-01").计时).toBe(true);
    // 在公海 / 市场成员名下的原因排在前面，不被暂缓盖掉
    expect(算三态(事实({ 驻场暂缓中: true, 负责人是市场: true }), 规则, "2026-12-01")).toMatchObject({ 原因: "市场成员名下" });
  });

  it("顺延天：只算起日晚于归零日的段；暂缓期间或之后有沟通的不扣", () => {
    const 段 = [{ 起: "2026-03-01", 止: "2026-03-31" }, { 起: "2026-06-01", 止: "2026-06-11" }];
    expect(驻场暂缓顺延天(段, "2026-02-01")).toBe(40);
    expect(驻场暂缓顺延天(段, "2026-03-15")).toBe(10);
    expect(驻场暂缓顺延天(段, "2026-06-01")).toBe(0);
    expect(驻场暂缓顺延天(undefined, "2026-02-01")).toBe(0);
  });

  it("撤销后接着原来的天数走：暂缓前第 50 天，暂缓 20 天，回岗当天还是第 50 天", () => {
    const 起算 = "2026-01-01";
    const 起 = 加天(起算, 50), 止 = 加天(起, 20);
    const r = 算三态(事实({ 系统起算日: 起算, 驻场暂缓段们: [{ 起, 止 }] }), 规则, 止);
    expect(r).toMatchObject({ 计时: true, 第几天: 50, 状态: "活跃" });
    // 不顺延的话这天已是 70
    expect(算三态(事实({ 系统起算日: 起算 }), 规则, 止)).toMatchObject({ 第几天: 70 });
  });

  it("暂缓期间有有效沟通：从那天起重算第 0 天，暂缓天数不再扣", () => {
    const 起 = "2026-03-01", 止 = "2026-03-21";
    const r = 算三态(事实({ 最近沟通日: "2026-03-05", 驻场暂缓段们: [{ 起, 止 }] }), 规则, 止);
    expect(r).toMatchObject({ 计时: true, 归零日: "2026-03-05", 第几天: 16 });
  });
});

describe("驻场暂缓 · 落库", () => {
  const 今天 = beijingDay(new Date());
  const 日 = (n: number) => 加天(今天, n);
  const 时 = (n: number) => new Date(`${日(n)}T10:00:00+08:00`);
  let 甲: string, 乙: string, 丙: string, 客户: string, 管: { id: string; name: string };

  const 开三态 = (起算前: number) => setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 日(-起算前) }, 三态: { ...默认三态规则, 开: true } });
  /** 某一天（今天 + n）这位客户的三态 */
  const 算 = async (n: number, id = 客户) => {
    const 规则们 = await 生效组织规则();
    const c = (await 收三态客户(prisma, [id], 规则们, await 读组织(), 时(n))).get(id)!;
    return 算三态(c.事实, 规则们.三态, 日(n));
  };

  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    甲 = (await prisma.user.create({ data: { email: "甲", name: "甲", title: "", role: "ADMIN", password: "x" } })).id;
    乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
    丙 = (await prisma.user.create({ data: { email: "丙", name: "丙", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "director" }, { userId: 乙, bizRole: "sales", line: "内贸" }, { userId: 丙, bizRole: "sales", line: "内贸" }] });
    管 = { id: 甲, name: "甲" };
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙, createdAt: new Date(`${日(-400)}T00:00:00+08:00`), contacts: { create: { name: "联系人", phone: "13800000001", isPrimary: true } } } })).id;
    await 开三态(70);
  });
  afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); });
  afterAll(async () => { await prisma.$disconnect(); });

  it("暂缓中不进沉睡、夜扫不动钟；撤销后接着原来的天数走", async () => {
    expect(await 算(0)).toMatchObject({ 计时: true, 第几天: 70, 状态: "活跃" });
    expect(await 开驻场暂缓(管, 乙, 时(0))).toMatchObject({ ok: true, 到期日: 日(30) });
    // 暂缓中：第 20 天本来是第 90 天沉睡，现在不计时
    expect(await 算(20)).toMatchObject({ 计时: false, 原因: "驻场暂缓" });
    await 三态夜扫(时(20));
    const 钟 = await prisma.entCustomerClock.findUnique({ where: { customerId: 客户 } });
    expect(钟?.state === undefined || 钟.state === "活跃").toBe(true);
    // 第 20 天回岗：当天仍是第 70 天；再过 15 天是 85，不是 105 沉睡
    expect(await 撤驻场暂缓(管, 时(20))).toMatchObject({ ok: true });
    expect(await 算(20)).toMatchObject({ 计时: true, 第几天: 70, 状态: "活跃" });
    expect(await 算(35)).toMatchObject({ 第几天: 85, 状态: "活跃" });
    expect(await 算(45)).toMatchObject({ 第几天: 95, 状态: "沉睡" });
    // 撤销、开启都有操作日志
    const 日志 = await prisma.auditLog.findMany({ where: { summary: { startsWith: "驻场暂缓" } } });
    expect(日志.length).toBe(2);
  });

  it("暂缓期间有有效沟通：从那天起重新算第 0 天（和别人一样）", async () => {
    await 开驻场暂缓(管, 乙, 时(0));
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "", content: "电话聊了预算和交付时间", occurredAt: 时(5) } });
    // 沟通日期在暂缓期间、但晚于今天的会被当写入时间（真实现在）；这里直接按沟通日算
    const 规则们 = await 生效组织规则();
    const c = (await 收三态客户(prisma, [客户], 规则们, await 读组织(), 时(30))).get(客户)!;
    const 沟通日 = c.事实.最近沟通日;
    expect(沟通日).not.toBeNull();
    const r = 算三态(c.事实, 规则们.三态, 日(30));
    expect(r.计时).toBe(true);
    if (r.计时) {
      expect(r.归零日).toBe(沟通日);
      expect(r.第几天).toBe(Math.round((Date.parse(日(30)) - Date.parse(沟通日!)) / 86400_000));
    }
  });

  it("30 天到期自动恢复计时，提醒发起人和所有系统管理员；没续就一直恢复", async () => {
    await 开驻场暂缓(管, 乙, 时(0));
    expect(await 算(29)).toMatchObject({ 计时: false });
    expect(await 算(30)).toMatchObject({ 计时: true, 第几天: 70, 状态: "活跃" });
    await 三态夜扫(时(30));
    await 等通知推完();
    const 通知 = await prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "tri-onsite-expire" } } });
    expect(通知.map((n) => n.userId)).toEqual([甲]);
    expect((await 读驻场暂缓()).当前?.到期已提醒).toBe(true);
    // 再扫一次不重复提醒
    await 三态夜扫(时(31));
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "tri-onsite-expire" } } })).toBe(1);
  });

  it("只限一位：已有人在暂缓，再给别人设被拒；撤销后可以换人", async () => {
    await 开驻场暂缓(管, 乙, 时(0));
    const r = await 开驻场暂缓(管, 丙, 时(1));
    expect(r).toMatchObject({ ok: false });
    expect(!r.ok && r.error).toContain("已有一位");
    await 撤驻场暂缓(管, 时(2));
    expect(await 开驻场暂缓(管, 丙, 时(3))).toMatchObject({ ok: true });
    expect(现在暂缓中(await 读驻场暂缓(), 日(4))?.userId).toBe(丙);
  });

  it("只有系统管理员能打 / 撤 / 续：没设业务角色、普通销售都被拒", async () => {
    const 无角色 = (await prisma.user.create({ data: { email: "丁", name: "丁", title: "", role: "ADMIN", password: "x" } })).id;
    for (const me of [{ id: 乙, name: "乙" }, { id: 无角色, name: "丁" }]) {
      expect(await 开驻场暂缓(me, 乙, 时(0))).toMatchObject({ ok: false });
    }
    await 开驻场暂缓(管, 乙, 时(0));
    expect(await 撤驻场暂缓({ id: 乙, name: "乙" }, 时(1))).toMatchObject({ ok: false });
    expect(await 续驻场暂缓({ id: 乙, name: "乙" }, 时(1))).toMatchObject({ ok: false });
    expect(现在暂缓中(await 读驻场暂缓(), 日(2))?.userId).toBe(乙);
  });

  it("续 30 天：暂缓中续 = 到期日顺延 30 天；到期后续 = 从今天重新停表，中间恢复计时的几天照常算", async () => {
    await 开驻场暂缓(管, 乙, 时(0));
    expect(await 续驻场暂缓(管, 时(10))).toMatchObject({ ok: true, 到期日: 日(60) });
    expect(await 算(59)).toMatchObject({ 计时: false });
    expect(await 算(60)).toMatchObject({ 计时: true, 第几天: 70 });
    // 到期后（第 65 天，恢复计时 5 天）再续：从第 65 天起再停 30 天
    expect(await 续驻场暂缓(管, 时(65))).toMatchObject({ ok: true, 到期日: 日(95) });
    expect(await 算(70)).toMatchObject({ 计时: false });
    expect(await 算(95)).toMatchObject({ 计时: true, 第几天: 70 + 5 });
  });
});
