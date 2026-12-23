/**
 * 驻场暂缓「填错了」：暂缓期间转走、不归零的客户也带着这段天数，去掉后要算进位数、通知现在的负责人（T-0892 审查）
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
import { 加天 } from "@/lib/enterprise/tri-state";
import { 开驻场暂缓, 撤驻场暂缓, 预览填错撤销 } from "@/lib/enterprise/tri-state-onsite";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { beijingDay } from "@/lib/business-clock";
import { 北京时刻 } from "./helpers/beijing-date";

describe("驻场暂缓 · 填错了，转走的客户", () => {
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

  it("第 10 天不归零转给丙、第 13 天选填错：算进位数，丙只收到自己那位，钟当场重算", async () => {
    const 转 = await 客(35), 留 = await 客(36);
    await 三态夜扫(时(0));
    expect(await 开驻场暂缓(管, 乙, 日(0), 时(0))).toMatchObject({ ok: true });
    await prisma.customerOwnerLog.create({ data: { customerId: 转, userId: 甲, fromOwnerId: 乙, toOwnerId: 丙, kind: "assign", at: 时(10), clockReset: false } });
    await prisma.customer.update({ where: { id: 转 }, data: { salesOwnerId: 丙 } });
    await 三态夜扫(时(13));
    expect(await 预览填错撤销(管, 乙, 日(0), 时(13))).toMatchObject({ ok: true, 影响: { 总数: 2 } });
    expect(await 撤驻场暂缓(管, 乙, 时(13), 日(0))).toEqual({ ok: true, 到期日: 日(14) });
    const 发 = await 快进();
    expect(发.map((x) => x.userId).sort()).toEqual([乙, 丙].sort());
    const 给丙 = 发.find((x) => x.userId === 丙)!, 给乙 = 发.find((x) => x.userId === 乙)!;
    expect(给丙.body).toContain("「客35」");
    expect(给丙.body).not.toContain("「客36」");
    expect(给丙.body).toContain("「乙」");
    expect(给乙.body).toContain("「客36」");
    expect(给乙.body).not.toContain("「客35」");
    expect((await prisma.entCustomerClock.findUnique({ where: { customerId: 转 } }))?.state).toBe("待回收");
    expect(留).toBeTruthy();
  });

  it("停用账号没通知到：提示写实际要通知的人；日志补上原来的结束日", async () => {
    await 客(35);
    await 三态夜扫(时(0));
    await 开驻场暂缓(管, 乙, 日(0), 时(0));
    await prisma.user.update({ where: { id: 乙 }, data: { active: false } });
    const 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
    const 写 = vi.spyOn(prisma.entNotice, "upsert").mockRejectedValue(new Error("写不进"));
    try {
      // 已到期的那一段：没有直属上级，条线上也只有系统管理员甲能接
      expect(await 撤驻场暂缓(管, 乙, 时(14), 日(0), false, true)).toMatchObject({ ok: true, 提示: "暂缓已撤销；没能通知到甲，请当面说一声" });
    } finally { 写.mockRestore(); 警.mockRestore(); }
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { summary: { contains: "填错" } } });
    expect(日志.summary).toContain(`${日(0)} 起、原到 ${日(14)} 结束`);
    expect(JSON.stringify(日志.detail)).toContain(`"原止日\\":\\"${日(14)}`);
  });
});
