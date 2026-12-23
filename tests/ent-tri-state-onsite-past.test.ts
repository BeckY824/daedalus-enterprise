/**
 * 驻场暂缓「填错了」：填错后又重设 / 续期的，前一段在历史里，能选着一起作废，到期日按两段都没有重算（T-0971）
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
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 三态提醒水位键 } from "@/lib/enterprise/tri-state-notice";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 开驻场暂缓, 撤驻场暂缓, 续驻场暂缓, 读驻场暂缓, 暂缓概览, 预览填错撤销 } from "@/lib/enterprise/tri-state-onsite";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { beijingDay } from "@/lib/business-clock";
import { 北京时刻 } from "./helpers/beijing-date";

describe("驻场暂缓 · 填错了，前一段也去掉", () => {
  const 今 = 北京时刻("2001-01-03 11:00"); // 注入的时钟
  const 今天 = beijingDay(今);
  const 日 = (n: number) => 加天(今天, n);
  const 时 = (n: number) => new Date(`${日(n)}T10:00:00+08:00`);
  let 甲: string, 乙: string, 丙: string, 管: { id: string; name: string };
  const 人 = async (名: string, role: string) => (await prisma.user.create({ data: { email: 名, name: 名, title: "", role, password: "x" } })).id;
  /** 乙名下放一位：今天正好走到第几天 */
  const 客 = async (d: number) => {
    const c = await prisma.customer.create({ data: { name: `客${d}`, phone: "", salesOwnerId: 乙, createdAt: 时(-300) } });
    await prisma.followUp.create({ data: { customerId: c.id, ownerId: 乙, type: "PHONE", title: "", content: "聊了报价和交期，下周再约时间细谈", occurredAt: 时(-d), createdAt: 时(-d) } });
    return c.id;
  };
  const 快进 = () => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "tri-onsite-wrong" } } });

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(今);
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    甲 = await 人("甲", "ADMIN"); 乙 = await 人("乙", "SALES"); 丙 = await 人("丙", "SALES");
    await prisma.entMember.createMany({ data: [{ userId: 甲, bizRole: "director" }, { userId: 乙, bizRole: "sales", line: "内贸" }, { userId: 丙, bizRole: "sales", line: "内贸" }] });
    管 = { id: 甲, name: "甲" };
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 日(-300) }, 三态: { ...默认三态规则, 开: true, 内贸: { 沉睡: 21, 待回收: 42, 进公海: 1 } } });
  });
  afterEach(async () => { await 等通知推完(); vi.useRealTimers(); vi.unstubAllEnvs(); });
  afterAll(async () => { await prisma.$disconnect(); });

  const 钟 = async (id: string) => prisma.entCustomerClock.findUnique({ where: { customerId: id } });
  const 旧 = { 起日: 日(0), 止日: 日(14) };
  /** 第 0 天填错一段、到期后第 14 天续了一段，现在第 16 天 */
  const 续过的 = async () => {
    await 三态夜扫(时(0));
    expect(await 开驻场暂缓(管, 乙, 日(0), 时(0))).toMatchObject({ ok: true });
    expect(await 续驻场暂缓(管, 乙, 时(14))).toMatchObject({ ok: true });
    await 三态夜扫(时(16));
  };

  it("到期后续过：框里写前一段和到期日从哪天变哪天；一起去掉后天数和从没设过一样，前一段留痕不删", async () => {
    const id = await 客(10);
    await 续过的();
    expect(暂缓概览(await 读驻场暂缓(), 日(16))).toMatchObject([{ 态: "暂缓中", 起日: 日(14), 旧段: 旧 }]);
    // 从没设过：最近沟通在第 -10 天，43 天后（第 33 天）到期；现在两段共 28 天算晚
    expect(await 预览填错撤销(管, 乙, 日(14), 时(16))).toMatchObject({ ok: true, 连旧段: { ...旧, 影响: { 总数: 0 }, 变化: [{ 原: 日(61), 新: 日(33), 数: 1 }] } });
    expect(await 撤驻场暂缓(管, 乙, 时(16), 日(14), false, false, 旧)).toMatchObject({ ok: true });
    const 存 = await 读驻场暂缓();
    expect(存.当前们).toEqual([]);
    expect(存.历史).toMatchObject([{ userId: 乙, ...旧, 作废: { 日: 日(16), 人Id: 甲 } }]);
    expect((await 钟(id))?.state).toBe("沉睡");
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { summary: { contains: "填错" } } });
    expect(日志.summary).toContain(`前一段 ${日(0)} 起、原到 ${日(14)} 结束`);
  });

  it("今天的夜扫和提醒都跑过、去掉后直接落进即将回收：变成哪天和最早进公海是同一天", async () => {
    await 客(26);
    await 续过的();
    await setSetting(三态提醒水位键, 日(16));
    const r = await 预览填错撤销(管, 乙, 日(14), 时(16));
    if (!r.ok || !r.连旧段) throw new Error("没算出来");
    expect(r.连旧段.影响.总数).toBe(1);
    expect(r.连旧段.变化.map((x) => x.新)).toEqual([r.连旧段.影响.最早日]);
  });

  it("框里「变成哪天」只数夜扫收得走的：交接中、等审批放回、有同事项目挡着的不数", async () => {
    await 客(10);
    const 交 = await 客(9), 批 = await 客(8), 挡 = await 客(7);
    await prisma.entHandover.create({ data: { kind: "转让", fromUserId: 乙, toUserId: 丙, byUserId: 乙, customerIds: JSON.stringify([交]) } });
    await prisma.entReleaseCap.create({ data: { userId: 乙, day: 日(0), kind: "customer", targetId: 批, status: "待审批" } });
    await prisma.project.create({ data: { name: "项目", customerId: 挡, ownerId: 丙, creatorId: 丙, createdAt: 时(-300) } });
    await 续过的();
    const r = await 预览填错撤销(管, 乙, 日(14), 时(16));
    if (!r.ok || !r.连旧段) throw new Error("没算出来");
    expect(r.连旧段.变化).toEqual([{ 原: 日(61), 新: 日(33), 数: 1 }]);
  });

  it("只选填错了：前一段照旧算暂缓", async () => {
    await 客(10);
    await 续过的();
    expect(await 撤驻场暂缓(管, 乙, 时(16), 日(14))).toMatchObject({ ok: true });
    expect((await 读驻场暂缓()).历史[0].作废).toBeUndefined();
  });

  it("两人同时点只成一个；前一段和页面对不上、按已回岗带前一段、不是系统管理员：都拒，两段不动", async () => {
    await 客(35);
    await 续过的();
    const 前 = await 读驻场暂缓();
    expect(await 撤驻场暂缓(管, 乙, 时(16), 日(14), false, false, { 起日: 日(1), 止日: 日(14) })).toEqual({ ok: false, error: "这一段暂缓刚被改过，请刷新后再看" });
    expect(await 撤驻场暂缓(管, 乙, 时(16), undefined, false, false, 旧)).toMatchObject({ ok: false });
    expect(await 撤驻场暂缓({ id: 乙, name: "乙" }, 乙, 时(16), 日(14), false, false, 旧)).toEqual({ ok: false, error: "只有系统管理员能设置驻场暂缓" });
    expect(await 读驻场暂缓()).toEqual(前);
    const 们 = await Promise.all([1, 2].map(() => 撤驻场暂缓(管, 乙, 时(16), 日(14), false, false, 旧)));
    expect(们.filter((x) => x.ok)).toHaveLength(1);
    expect(们.find((x) => !x.ok)).toMatchObject({ error: expect.stringMatching(/没有在驻场暂缓|刚被改过/) });
    const 发 = await 快进();
    expect(发).toHaveLength(1);
    expect(发[0].body).toContain(`从 ${日(0)} 起`);
  });

  it("已回岗后又重设：只作废紧挨着的前一段，更早的、别人的不动；已作废的不再给选", async () => {
    await 开驻场暂缓(管, 丙, 日(0), 时(0));
    await 撤驻场暂缓(管, 丙, 时(2));
    await 开驻场暂缓(管, 丙, 日(3), 时(3));
    await 开驻场暂缓(管, 乙, 日(0), 时(0));
    await 撤驻场暂缓(管, 乙, 时(2));
    await 开驻场暂缓(管, 乙, 日(3), 时(3));
    await 撤驻场暂缓(管, 乙, 时(5));
    await 开驻场暂缓(管, 乙, 日(6), 时(6));
    // 当天开始的也给选
    expect(暂缓概览(await 读驻场暂缓(), 日(6)).find((x) => x.userId === 乙)?.旧段).toEqual({ 起日: 日(3), 止日: 日(5) });
    expect(await 撤驻场暂缓(管, 乙, 时(6), 日(6), false, false, { 起日: 日(3), 止日: 日(5) })).toMatchObject({ ok: true });
    expect((await 读驻场暂缓()).历史.filter((x) => !x.作废).map((x) => [x.userId, x.起日])).toEqual([[丙, 日(0)], [乙, 日(0)]]);
    await 开驻场暂缓(管, 乙, 日(7), 时(7));
    expect(暂缓概览(await 读驻场暂缓(), 日(7)).find((x) => x.userId === 乙)).not.toHaveProperty("旧段");
  });
});
