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

// 造「位数没算出来」：读走只读通道，spy 不到 prisma 的查询，改成让这一步抛错
const 读不出 = vi.hoisted(() => ({ 开: false }));
vi.mock("@/lib/enterprise/release-cap", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/release-cap")>();
  return { ...m, 待审批的客户ids: async (...a: Parameters<typeof m.待审批的客户ids>) => { if (读不出.开) throw new Error("读不出"); return m.待审批的客户ids(...a); } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 读组织 } from "@/lib/enterprise/org";
import { 三态夜扫, 收三态客户 } from "@/lib/enterprise/tri-state-db";
import { 算三态, 驻场暂缓顺延天, 加天, type 三态事实 } from "@/lib/enterprise/tri-state";
import { 开驻场暂缓, 撤驻场暂缓, 续驻场暂缓, 读驻场暂缓, 某人现在暂缓中, 恢复影响of, 影响话, 客户的暂缓段们, 规整存档, 预览填错撤销 } from "@/lib/enterprise/tri-state-onsite";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 钟上三态提醒 } from "@/lib/enterprise/tri-state-notice";
import { 三态标们, 三态筛选条件 } from "@/lib/enterprise/tri-state-list";
import { 读三态条 } from "@/lib/enterprise/tri-state-detail";
import { 三态标字 } from "@/lib/enterprise/tri-state-label";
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

  it("顺延天（冻结）：每段从 max(归零日, 起日) 到止日不走；回岗后的沟通不扣", () => {
    const 段 = [{ 起: "2026-03-01", 止: "2026-03-31" }, { 起: "2026-06-01", 止: "2026-06-11" }];
    expect(驻场暂缓顺延天(段, "2026-02-01")).toBe(40);
    expect(驻场暂缓顺延天(段, "2026-03-15")).toBe(16 + 10);
    expect(驻场暂缓顺延天(段, "2026-06-01")).toBe(10);
    expect(驻场暂缓顺延天(段, "2026-06-20")).toBe(0);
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

  it("暂缓期间有有效沟通（E-677）：计时归零，但冻结期内不走，冻结结束那天才是第 0 天", () => {
    const 起 = "2026-03-01", 止 = "2026-03-21";
    const 段们 = [{ 起, 止 }];
    expect(算三态(事实({ 最近沟通日: "2026-03-05", 驻场暂缓段们: 段们 }), 规则, 止)).toMatchObject({ 计时: true, 基准日: 止, 第几天: 0 });
    expect(算三态(事实({ 最近沟通日: "2026-03-05", 驻场暂缓段们: 段们 }), 规则, "2026-03-31")).toMatchObject({ 第几天: 10 });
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
    expect(await 开驻场暂缓(管, 乙, 日(0), 时(0))).toMatchObject({ ok: true, 到期日: 日(14) });
    // 暂缓中：第 10 天，现在不计时
    expect(await 算(10)).toMatchObject({ 计时: false, 原因: "驻场暂缓" });
    await 三态夜扫(时(10));
    const 钟 = await prisma.entCustomerClock.findUnique({ where: { customerId: 客户 } });
    expect(钟?.state === undefined || 钟.state === "活跃").toBe(true);
    // 第 10 天回岗：当天仍是第 70 天；再过 15 天是 85（不是 95 沉睡），再过 10 天 95 才进沉睡
    expect(await 撤驻场暂缓(管, 乙, 时(10))).toMatchObject({ ok: true });
    expect(await 算(10)).toMatchObject({ 计时: true, 第几天: 70, 状态: "活跃" });
    expect(await 算(25)).toMatchObject({ 第几天: 85, 状态: "活跃" });
    expect(await 算(35)).toMatchObject({ 第几天: 95, 状态: "沉睡" });
    // 撤销、开启都有操作日志
    const 日志 = await prisma.auditLog.findMany({ where: { summary: { startsWith: "驻场暂缓" } } });
    expect(日志.length).toBe(2);
  });

  /** 不归零的转让：写换人日志 + 改负责人 */
  const 转让 = async (从: string, 到: string, n: number) => {
    await prisma.customerOwnerLog.create({ data: { customerId: 客户, userId: 甲, fromOwnerId: 从, toOwnerId: 到, kind: "assign", at: 时(n), clockReset: false } });
    await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 到 } });
  };

  it("冻结中转让（不归零）：已冻结的天数跟着客户走，转出后按新负责人照常走，当晚不进公海", async () => {
    await 开驻场暂缓(管, 乙, 日(0), 时(0));
    await 转让(乙, 丙, 10);
    // 转让当天：冻结了 10 天，基准日顺延 10 天，仍是第 70 天（不是 80）
    expect(await 算(10)).toMatchObject({ 计时: true, 第几天: 70, 状态: "活跃" });
    expect(await 算(20)).toMatchObject({ 第几天: 80 });
    await 三态夜扫(时(10));
    expect(await prisma.customerPool.count({ where: { customerId: 客户 } })).toBe(0);
  });

  it("转给有冻结历史的人：只算客户在他名下期间的段，转入前的冻结不白拿", async () => {
    await 开驻场暂缓(管, 丙, 日(0), 时(0));
    await 撤驻场暂缓(管, 乙, 时(5));
    await 转让(乙, 丙, 20);
    // 丙 [0,5) 的冻结在客户转入前，不算：第 20 天仍是 70 + 20
    expect(await 算(20)).toMatchObject({ 计时: true, 第几天: 90 });
    expect(await 算(25)).toMatchObject({ 第几天: 95 });
  });

  it("客户的暂缓段们：切到各任名下期间、合并去重叠；没换过人照旧", () => {
    const 存 = 规整存档({ 当前: null, 历史: [{ userId: "A", 起日: "2026-03-01", 止日: "2026-03-15" }, { userId: "B", 起日: "2026-02-01", 止日: "2026-02-10" }] });
    const 换 = [{ at: new Date("2026-03-11T10:00:00+08:00"), fromOwnerId: "A" }];
    expect(客户的暂缓段们(存, "B", "c", "2026-04-01", 换)).toEqual([{ 起: "2026-03-01", 止: "2026-03-11" }]);
    expect(客户的暂缓段们(存, "A", "c", "2026-04-01", [])).toEqual([{ 起: "2026-03-01", 止: "2026-03-15" }]);
  });

  it("暂缓期间有有效沟通：归零，冻结结束后从 0 开始走（不是沟通当天就开始）", async () => {
    await 开驻场暂缓(管, 乙, 日(0), 时(0));
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "", content: "电话聊了预算和交付时间", occurredAt: 时(0) } });
    expect(await 算(10)).toMatchObject({ 计时: false });
    expect(await 算(14)).toMatchObject({ 计时: true, 第几天: 0, 状态: "活跃" });
    expect(await 算(24)).toMatchObject({ 第几天: 10 });
  });

  it("刚进池、计时为 0 的客户冻结满 14 天：第 35 天第一次提醒、第 57 天进公海（21 / 42 / 1）", async () => {
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 今天 }, 三态: { ...默认三态规则, 开: true, 内贸: { 沉睡: 21, 待回收: 42, 进公海: 1 }, 外贸: { 沉睡: 21, 待回收: 42, 进公海: 1 } } });
    invalidateSettingsCache();
    const 进公海格 = (await 生效组织规则()).三态.内贸.进公海;
    await 开驻场暂缓(管, 乙, 日(0), 时(0));
    expect(await 算(13)).toMatchObject({ 计时: false });
    expect(await 算(34)).toMatchObject({ 计时: true, 状态: "活跃", 提醒: null });
    const r35 = await 算(35);
    // 第 35 天进沉睡待定、当天第一次提醒；进公海节点是第 57 天（冻结 14 天 + 原来的 43 天）
    expect(r35).toMatchObject({ 计时: true, 状态: "沉睡", 第几天: 21, 提醒: { 事由: "进入沉睡" }, 节点: { 进公海: 日(14 + 42 + 进公海格) } });
    // 第三格填 1（E-680 的 21 / 42 / 1，需要 #579「进公海最小 1」）时就是第 57 天；本分支还没有 #579，按生效的第三格算
    if (进公海格 === 1) expect(r35.计时 && r35.节点.进公海).toBe(日(57));
  });

  it("冻结开始时已经到期的客户不受影响：照常计时、照常收；别的客户冻结", async () => {
    const 到期 = 客户;
    const 别的 = (await prisma.customer.create({ data: { name: "客户丙", phone: "", salesOwnerId: 乙, createdAt: new Date(`${日(-400)}T00:00:00+08:00`), contacts: { create: { name: "联系人三", phone: "13800000003", isPrimary: true } } } })).id;
    await prisma.entCustomerClock.create({ data: { customerId: 到期, state: "待回收", enteredDay: 日(-100), noticeCount: 3, lastNoticeDay: 日(-80) } });
    await 开三态(400);
    expect(await 算(0, 到期)).toMatchObject({ 计时: true, 状态: "该进公海" });
    await 开驻场暂缓(管, 乙, 日(0), 时(0));
    expect((await 读驻场暂缓()).当前们[0]?.不受影响ids).toEqual([到期]);
    expect(await 算(5, 到期)).toMatchObject({ 计时: true, 状态: "该进公海" });
    expect(await 算(5, 别的)).toMatchObject({ 计时: false, 原因: "驻场暂缓" });
  });

  it("14 天到期自动恢复计时；到期前 2 天预告，到期当天提醒，都写恢复后放掉多少位；没续就一直恢复", async () => {
    await 开驻场暂缓(管, 乙, 日(0), 时(0));
    expect(await 算(13)).toMatchObject({ 计时: false });
    expect(await 算(14)).toMatchObject({ 计时: true, 第几天: 70, 状态: "活跃" });
    await 三态夜扫(时(11));
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "tri-onsite-pre" } } })).toBe(0);
    await 三态夜扫(时(12));
    await 等通知推完();
    const 预告 = await prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "tri-onsite-pre" } } });
    expect(预告.map((n) => n.userId)).toEqual([甲]);
    expect(预告[0].body).toContain("恢复计时后：他名下在计时的客户共 1 位");
    await 三态夜扫(时(13));
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "tri-onsite-pre" } } })).toBe(1);
    await 三态夜扫(时(14));
    await 等通知推完();
    const 通知 = await prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "tri-onsite-expire" } } });
    expect(通知.map((n) => n.userId)).toEqual([甲]);
    expect(通知[0].body).toContain("恢复计时后：他名下在计时的客户共 1 位");
    expect((await 读驻场暂缓()).当前们[0]?.到期已提醒).toBe(true);
    await 三态夜扫(时(15));
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "tri-onsite-expire" } } })).toBe(1);
  });

  it("恢复影响：写出总数、最早一批进公海的日期和人数、14 天内人数", async () => {
    // 第 70 天的客户，恢复当天（到期日）算：沉睡 / 待回收 / 进公海节点都在 14 天窗外时没有人进公海
    await 开驻场暂缓(管, 乙, 日(0), 时(0));
    const c = (await 读驻场暂缓()).当前们[0]!;
    expect(await 恢复影响of(c, await 读组织())).toMatchObject({ 总数: 1, 最早日: null, 窗内数: 0, 窗止: 日(28) });
    expect(影响话(await 恢复影响of(c, await 读组织()))).toContain("没有客户会进公海");
    // 一位冻结前就在待回收、提醒发够的：恢复当天就进公海（在不受影响名单里则不冻结——这里用起算日更早的另一位负责人名下客户验证最早日 = 到期日）
    await prisma.entCustomerClock.create({ data: { customerId: 客户, state: "待回收", enteredDay: 日(-100), noticeCount: 3, lastNoticeDay: 日(-80) } });
    await 开三态(400);
    const x = await 恢复影响of(c, await 读组织());
    expect(x).toMatchObject({ 总数: 1, 最早日: 日(14), 最早数: 1, 窗内数: 1 });
    expect(影响话(x)).toContain(`最早一批 ${日(14)} 进公海，最多 1 位`);
  });

  it("开始日：手填、到期日已过的不让设、不填不生效；排在以后的到起日前照常计时，可取消", async () => {
    expect(await 开驻场暂缓(管, 乙, "", 时(0))).toMatchObject({ ok: false });
    const 过去 = await 开驻场暂缓(管, 乙, 日(-14), 时(0));
    expect(过去).toMatchObject({ ok: false });
    expect(!过去.ok && 过去.error).toContain("不用补设");
    expect((await 读驻场暂缓()).当前们).toEqual([]);
    expect(await 开驻场暂缓(管, 乙, 日(5), 时(0))).toMatchObject({ ok: true, 到期日: 日(19) });
    // 起日前：照常计时，不被提前冻结
    expect(await 算(3)).toMatchObject({ 计时: true, 第几天: 73 });
    expect(await 算(5)).toMatchObject({ 计时: false, 原因: "驻场暂缓" });
    expect(await 续驻场暂缓(管, 乙, 时(1))).toMatchObject({ ok: false });
    expect(await 撤驻场暂缓(管, 乙, 时(2))).toMatchObject({ ok: true });
    expect((await 读驻场暂缓()).当前们).toEqual([]);
    expect(await 算(5)).toMatchObject({ 计时: true, 第几天: 75 });
  });

  it("起日在以后：起日当晚夜扫前定下「开始那刻已到期」的客户", async () => {
    await prisma.entCustomerClock.create({ data: { customerId: 客户, state: "待回收", enteredDay: 日(-100), noticeCount: 3, lastNoticeDay: 日(-80) } });
    await 开三态(400);
    await 开驻场暂缓(管, 乙, 日(3), 时(0));
    expect((await 读驻场暂缓()).当前们[0]).toMatchObject({ 免已定: false, 不受影响ids: [] });
    await 三态夜扫(时(3));
    expect((await 读驻场暂缓()).当前们[0]).toMatchObject({ 免已定: true, 不受影响ids: [客户] });
  });

  it("可同时多位：两人各一条、各自起止；同一人重复开被拒（先写的算数，不覆盖）；撤一位不影响另一位", async () => {
    expect(await 开驻场暂缓(管, 乙, 日(0), 时(0))).toMatchObject({ ok: true, 到期日: 日(14) });
    expect(await 开驻场暂缓(管, 丙, 日(1), 时(1))).toMatchObject({ ok: true, 到期日: 日(15) });
    const 存 = await 读驻场暂缓();
    expect(存.当前们.map((c) => [c.userId, c.起日, c.到期日]).sort()).toEqual([[乙, 日(0), 日(14)], [丙, 日(1), 日(15)]].sort());
    const 重复 = await 开驻场暂缓(管, 乙, 日(2), 时(2));
    expect(重复).toMatchObject({ ok: false });
    expect(!重复.ok && 重复.error).toContain("同一个人同一时间只能一条");
    expect((await 读驻场暂缓()).当前们.find((c) => c.userId === 乙)?.起日).toBe(日(0));
    // 两位的客户都停表
    const 丙客户 = (await prisma.customer.create({ data: { name: "客户丙二", phone: "", salesOwnerId: 丙, createdAt: new Date(`${日(-400)}T00:00:00+08:00`), contacts: { create: { name: "联系人五", phone: "13800000005", isPrimary: true } } } })).id;
    expect(await 算(5)).toMatchObject({ 计时: false, 原因: "驻场暂缓" });
    expect(await 算(5, 丙客户)).toMatchObject({ 计时: false, 原因: "驻场暂缓" });
    // 今天只有乙在暂缓中（丙明天才开始）
    expect(await 三态筛选条件("驻场暂缓")).toEqual({ salesOwnerId: { in: [乙] }, pool: { is: null }, poolInvalidAt: null });
    // 撤乙：丙不受影响
    expect(await 撤驻场暂缓(管, 乙, 时(3))).toMatchObject({ ok: true });
    expect(await 算(5)).toMatchObject({ 计时: true });
    expect(await 算(5, 丙客户)).toMatchObject({ 计时: false });
    expect(await 撤驻场暂缓(管, 乙, 时(3))).toMatchObject({ ok: false });
    // 撤销后同一人可再设
    expect(await 开驻场暂缓(管, 乙, 日(4), 时(4))).toMatchObject({ ok: true });
  });

  describe("T-0212 ① 暂缓前已沉睡的客户：撤销 / 到期重算不归零成活跃（E-675 接着原来的天数走）", () => {
    // 固定注入时钟：基准日用固定的过去日，期望按输入日期推算；不碰真实今天
    const 基 = 加天("2000-01-01", 9000); // 固定过去基准日（沟通 / 留痕不能在「真实现在」之后，所以取固定的过去；不写近期日期字面量）
    const 基日 = (n: number) => 加天(基, n);
    const 基时 = (n: number) => new Date(`${基日(n)}T10:00:00+08:00`);
    const 算基 = async (n: number, id = 客户) => {
      const 规则们 = await 生效组织规则();
      const c = (await 收三态客户(prisma, [id], 规则们, await 读组织(), 基时(n))).get(id)!;
      return 算三态(c.事实, 规则们.三态, 基日(n));
    };
    const 钟态 = async (id = 客户) => (await prisma.entCustomerClock.findUnique({ where: { customerId: id } }))?.state;
    beforeEach(async () => {
      // 起算日 = 基 - 95：开始暂缓当天是第 95 天，已沉睡（默认 90 天进沉睡）
      await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 基日(-95) }, 三态: { ...默认三态规则, 开: true } });
      invalidateSettingsCache();
      await prisma.entCustomerClock.upsert({ where: { customerId: 客户 }, update: { state: "沉睡", enteredDay: 基日(-5) }, create: { customerId: 客户, state: "沉睡", enteredDay: 基日(-5), noticeCount: 0 } });
    });

    it("撤销：暂缓前第 95 天已沉睡，暂缓 5 天后撤销，回岗仍是第 95 天沉睡，钟没被写回活跃", async () => {
      expect(await 算基(0)).toMatchObject({ 计时: true, 第几天: 95, 状态: "沉睡" });
      expect(await 开驻场暂缓(管, 乙, 基日(0), 基时(0))).toMatchObject({ ok: true });
      await 三态夜扫(基时(3));
      expect(await 撤驻场暂缓(管, 乙, 基时(5))).toMatchObject({ ok: true });
      expect(await 算基(5)).toMatchObject({ 计时: true, 第几天: 95, 状态: "沉睡" });
      expect(await 钟态()).toBe("沉睡");
      // 之后接着走：再过 4 天第 99 天，仍沉睡
      expect(await 算基(9)).toMatchObject({ 第几天: 99, 状态: "沉睡" });
    });

    it("沉睡来自真实沟通（不是起算日）：撤销 / 到期 / 补设后仍沉睡、天数接着算", async () => {
      await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 基日(-400) }, 三态: { ...默认三态规则, 开: true } });
      invalidateSettingsCache();
      await prisma.followUp.create({ data: { customerId: 客户, ownerId: 乙, type: "PHONE", title: "", content: "电话聊了预算和交付时间", occurredAt: 基时(-95) } });
      expect(await 算基(0)).toMatchObject({ 计时: true, 第几天: 95, 状态: "沉睡" });
      await 开驻场暂缓(管, 乙, 基日(0), 基时(0));
      await 撤驻场暂缓(管, 乙, 基时(4));
      expect(await 算基(4)).toMatchObject({ 第几天: 95, 状态: "沉睡" });
      expect(await 钟态()).toBe("沉睡");
      // 再开一段（补设，起日在过去）后到期
      expect(await 开驻场暂缓(管, 乙, 基日(2), 基时(5))).toMatchObject({ ok: true });
      await 三态夜扫(基时(16));
      expect(await 算基(16)).toMatchObject({ 计时: true, 状态: "沉睡" });
      expect(await 钟态()).toBe("沉睡");
    });

    it("开始当天就撤销（起 = 止）：不归零", async () => {
      await 开驻场暂缓(管, 乙, 基日(0), 基时(0));
      await 撤驻场暂缓(管, 乙, 基时(0));
      expect(await 算基(0)).toMatchObject({ 计时: true, 第几天: 95, 状态: "沉睡" });
      expect(await 钟态()).toBe("沉睡");
    });

    it("到期：暂缓满 14 天自动恢复，夜扫后仍是沉睡、第 95 天接着走", async () => {
      await 开驻场暂缓(管, 乙, 基日(0), 基时(0));
      await 三态夜扫(基时(14));
      expect(await 算基(14)).toMatchObject({ 计时: true, 第几天: 95, 状态: "沉睡" });
      expect(await 钟态()).toBe("沉睡");
    });

    it("T-0212 ② 筛选条件按人拼：每位暂缓人只排除自己的「不受影响」名单，不串给别人", async () => {
      // 甲=管理员；乙、丙各一条暂缓，丙名下一位客户是「开始那刻已到期」的不受影响；这位客户的 id 不能排除乙名下的客户
      const 丙客 = (await prisma.customer.create({ data: { name: "客户丙", phone: "", salesOwnerId: 丙, createdAt: new Date(`${基日(-400)}T00:00:00+08:00`), contacts: { create: { name: "联系人三", phone: "13800000003", isPrimary: true } } } })).id;
      await setSetting("entTriOnsiteHold", {
        当前们: [
          { userId: 乙, 起日: 基日(0), 到期日: 基日(14), 发起人Id: 甲, 撤销日: null, 续了几次: 0, 到期已提醒: false, 免已定: true, 不受影响ids: [] },
          { userId: 丙, 起日: 基日(0), 到期日: 基日(14), 发起人Id: 甲, 撤销日: null, 续了几次: 0, 到期已提醒: false, 免已定: true, 不受影响ids: [丙客] },
        ],
        历史: [],
      });
      invalidateSettingsCache();
      const 条件 = await 三态筛选条件("驻场暂缓", 基日(0));
      const ids = (await prisma.customer.findMany({ where: 条件 ?? {}, select: { id: true } })).map((x) => x.id);
      expect(ids).toEqual([客户]);
      // 客户转给丙之后，乙名下那份免名单里没有它：它属于丙，丙的免名单里也没有 → 仍被筛出（以前合并成一张名单会因乙的免名单误排）
      await setSetting("entTriOnsiteHold", {
        当前们: [
          { userId: 乙, 起日: 基日(0), 到期日: 基日(14), 发起人Id: 甲, 撤销日: null, 续了几次: 0, 到期已提醒: false, 免已定: true, 不受影响ids: [客户] },
          { userId: 丙, 起日: 基日(0), 到期日: 基日(14), 发起人Id: 甲, 撤销日: null, 续了几次: 0, 到期已提醒: false, 免已定: true, 不受影响ids: [] },
        ],
        历史: [],
      });
      invalidateSettingsCache();
      await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 丙 } });
      const ids2 = (await prisma.customer.findMany({ where: (await 三态筛选条件("驻场暂缓", 基日(0))) ?? {}, select: { id: true } })).map((x) => x.id).sort();
      expect(ids2).toEqual([客户, 丙客].sort());
      // 免已定=false（还没定名单）按没有免算：和 客户在暂缓 一致
      await setSetting("entTriOnsiteHold", { 当前们: [{ userId: 乙, 起日: 基日(0), 到期日: 基日(14), 发起人Id: 甲, 撤销日: null, 续了几次: 0, 到期已提醒: false, 免已定: false, 不受影响ids: [客户] }], 历史: [] });
      invalidateSettingsCache();
      await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 乙 } });
      expect((await prisma.customer.findMany({ where: (await 三态筛选条件("驻场暂缓", 基日(0))) ?? {}, select: { id: true } })).map((x) => x.id)).toEqual([客户]);
    });

  it("T-0212 ③ 写回按白名单：读一写一次后已知字段（含预告已发）都在，没认出的多余字段不再原样带回", async () => {
    const 带 = { userId: 乙, 起日: 基日(0), 到期日: 基日(14), 发起人Id: 甲, 撤销日: null, 续了几次: 0, 到期已提醒: false, 预告已发: true, 备注X: "多余字段" };
    const 规 = 规整存档({ 当前们: [带], 历史: [] }).当前们[0] as unknown as Record<string, unknown>;
    expect(规.备注X).toBeUndefined();
    expect(规.预告已发).toBe(true);
    await setSetting("entTriOnsiteHold", { 当前们: [带], 历史: [] });
    invalidateSettingsCache();
    expect(await 续驻场暂缓(管, 乙, 基时(10))).toMatchObject({ ok: true });
    const 后 = (await 读驻场暂缓()).当前们[0] as unknown as Record<string, unknown>;
    expect(后.备注X).toBeUndefined();
    expect(后).toMatchObject({ userId: 乙, 起日: 基日(0), 续了几次: 1 });
  });

  it("T-0212 ① 多人：两人同时暂缓、其中一人撤销，另一人名下的沉睡客户不变（仍冻结，到期后接着第 95 天）", async () => {
    const 丙客 = (await prisma.customer.create({ data: { name: "客户丙三", phone: "", salesOwnerId: 丙, createdAt: new Date(`${基日(-400)}T00:00:00+08:00`), contacts: { create: { name: "联系人六", phone: "13800000006", isPrimary: true } } } })).id;
    await prisma.entCustomerClock.create({ data: { customerId: 丙客, state: "沉睡", enteredDay: 基日(-5), noticeCount: 0 } });
    expect(await 开驻场暂缓(管, 乙, 基日(0), 基时(0))).toMatchObject({ ok: true });
    expect(await 开驻场暂缓(管, 丙, 基日(0), 基时(0))).toMatchObject({ ok: true });
    await 三态夜扫(基时(3));
    expect(await 撤驻场暂缓(管, 丙, 基时(5))).toMatchObject({ ok: true });
    // 乙名下的客户仍在冻结，钟没动
    expect(await 算基(5)).toMatchObject({ 计时: false, 原因: "驻场暂缓" });
    expect(await 钟态()).toBe("沉睡");
    // 丙名下的回岗接着第 95 天
    expect(await 算基(5, 丙客)).toMatchObject({ 计时: true, 第几天: 95, 状态: "沉睡" });
    expect(await 钟态(丙客)).toBe("沉睡");
    // 乙到期后接着走
    await 三态夜扫(基时(14));
    expect(await 算基(14)).toMatchObject({ 计时: true, 第几天: 95, 状态: "沉睡" });
    expect(await 钟态()).toBe("沉睡");
  });

  it("补设过去的开始日：暂缓前已沉睡，补设后重算（含到期当晚）不归零", async () => {
      expect(await 开驻场暂缓(管, 乙, 基日(-3), 基时(0))).toMatchObject({ ok: true });
      expect(await 钟态()).toBe("沉睡");
      await 三态夜扫(基时(11));
      expect(await 算基(11)).toMatchObject({ 计时: true, 第几天: 95 - 3, 状态: "沉睡" });
    });
  });

  it("补设过去的开始日：回收天数按扣掉暂缓区间重算；不发任何提醒、夜扫也不集中补发；区间之后照常提醒", async () => {
    // 今天 = 第 95 天（没冻结本来是沉睡），钟上已是沉睡
    await 开三态(95);
    await prisma.entCustomerClock.create({ data: { customerId: 客户, state: "沉睡", enteredDay: 日(-5), noticeCount: 0 } });
    expect(await 算(0)).toMatchObject({ 计时: true, 第几天: 95, 状态: "沉睡" });
    const 前通知 = await prisma.entNotice.count();
    // 补设：10 天前开始，14 天，到期 = 日(4)
    expect(await 开驻场暂缓(管, 乙, 日(-10), 时(0))).toMatchObject({ ok: true, 到期日: 日(4) });
    expect(await prisma.entNotice.count()).toBe(前通知);
    // 区间内不计时；到期日当天恢复，第几天 = 起日那天的天数（第 85 天）：10 天的区间被扣掉
    expect(await 算(0)).toMatchObject({ 计时: false, 原因: "驻场暂缓" });
    expect(await 算(4)).toMatchObject({ 计时: true, 第几天: 85, 状态: "活跃" });
    // 补设后马上夜扫：冻结中不动钟、没有任何提醒弹出
    await 三态夜扫(时(0));
    await 等通知推完();
    expect((await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "tri-" } } }))).toBe(0);
    // 同一人再补设被拒
    expect(await 开驻场暂缓(管, 乙, 日(-9), 时(0))).toMatchObject({ ok: false });
    // 到期当天恢复：钟按扣掉区间的天数回到活跃（不是原来的沉睡），回收类提醒一条没有，只有「已恢复计时」那一条
    await 三态夜扫(时(4));
    await 等通知推完();
    expect((await prisma.entCustomerClock.findUnique({ where: { customerId: 客户 } }))?.state).toBe("活跃");
    expect(await prisma.entNotice.count({ where: { NOT: { dedupeKey: { startsWith: "tri-onsite-expire" } } } })).toBe(前通知);
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "tri-onsite-expire" } } })).toBe(1);
  });

  describe("T-0857 撤销时说明是「填错了」：整段当没设过；「回岗了」照旧算冻结", () => {
    const 钟 = () => prisma.entCustomerClock.findUnique({ where: { customerId: 客户 }, select: { state: true, enteredDay: true, noticeCount: true, lastNoticeDay: true } });
    beforeEach(async () => {
      await 开三态(95);
      await 三态夜扫(时(0));
      await 等通知推完();
    });

    it("补设 10 天前、当天发现填错撤销：天数、状态、钟和从没设过一样，存档里不留这一段；再按对的日子补设，只算对的那段", async () => {
      const 前 = await 算(0), 前钟 = await 钟();
      expect(前).toMatchObject({ 第几天: 95, 状态: "沉睡" });
      expect(await 开驻场暂缓(管, 乙, 日(-10), 时(0))).toMatchObject({ ok: true });
      expect(await 撤驻场暂缓(管, 乙, 时(0), 日(-10))).toMatchObject({ ok: true });
      expect(await 算(0)).toEqual(前);
      expect(await 算(5)).toMatchObject({ 第几天: 100 });
      expect(await 钟()).toEqual(前钟);
      expect(await 读驻场暂缓()).toEqual({ 当前们: [], 历史: [] });
      expect(await prisma.auditLog.count({ where: { summary: { contains: "填错" } } })).toBe(1);
      // 真的从 3 天前开始驻场：重新补设，第 4 天回岗，只扣这 7 天
      expect(await 开驻场暂缓(管, 乙, 日(-3), 时(0))).toMatchObject({ ok: true });
      expect(await 撤驻场暂缓(管, 乙, 时(4))).toMatchObject({ ok: true });
      expect(await 算(4)).toMatchObject({ 计时: true, 第几天: 95 + 4 - 7 });
    });

    it("过了 3 天才发现填错：补设前后的天都不算冻结", async () => {
      await 开驻场暂缓(管, 乙, 日(-10), 时(0));
      expect(await 撤驻场暂缓(管, 乙, 时(3), 日(-10))).toMatchObject({ ok: true });
      expect(await 算(3)).toMatchObject({ 计时: true, 第几天: 98 });
    });

    it("补设后真的回岗了（M-公海-72）：从开始日到回岗那天照旧都算冻结", async () => {
      await 开驻场暂缓(管, 乙, 日(-10), 时(0));
      expect(await 撤驻场暂缓(管, 乙, 时(3))).toMatchObject({ ok: true });
      expect(await 算(3)).toMatchObject({ 计时: true, 第几天: 85 });
    });

    it("只去掉填错的那一段：以前真驻场过的照算", async () => {
      await 开驻场暂缓(管, 乙, 日(-30), 时(-30));
      await 撤驻场暂缓(管, 乙, 时(-25));
      expect(await 算(0)).toMatchObject({ 第几天: 90 });
      await 开驻场暂缓(管, 乙, 日(-10), 时(0));
      await 撤驻场暂缓(管, 乙, 时(0), 日(-10));
      expect(await 算(0)).toMatchObject({ 第几天: 90 });
    });

    it("页面上看的那一段已被别人换掉、或不是系统管理员：不动", async () => {
      await 开驻场暂缓(管, 乙, 日(-3), 时(0));
      expect(await 撤驻场暂缓(管, 乙, 时(0), 日(-10))).toMatchObject({ ok: false });
      expect(await 撤驻场暂缓({ id: 丙, name: "丙" }, 乙, 时(0), 日(-3))).toMatchObject({ ok: false });
      expect((await 读驻场暂缓()).当前们).toHaveLength(1);
    });
  });

  describe("T-0857 填错了会让客户当晚起进公海：撤销前写位数、撤销当场通知负责人（21 / 42 / 1）", () => {
    const 点 = (n: number, 几点: string) => new Date(`${日(n)}T${几点}:00+08:00`);
    /** 一天：00:05 夜扫、09:00 提醒 */
    const 过一天 = async (n: number) => {
      const 收 = (await 三态夜扫(点(n, "00:05")))!.进公海;
      await 钟上三态提醒(点(n, "09:00"));
      await 等通知推完();
      return 收;
    };
    const 号of = new Map<string, string>();
    const 快进 = () => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "tri-onsite-wrong" } } });
    /** 名下各放一位：设暂缓那天（今天）正好走到第几天 */
    const 备 = async (第几天们: number[]) => {
      号of.clear();
      await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 日(-300) }, 三态: { ...默认三态规则, 开: true, 内贸: { 沉睡: 21, 待回收: 42, 进公海: 1 } } });
      await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 丙 } });
      for (const d of 第几天们) {
        const c = await prisma.customer.create({ data: { name: `客${d}`, phone: "", salesOwnerId: 乙, createdAt: 时(-300) } });
        await prisma.followUp.create({ data: { customerId: c.id, ownerId: 乙, type: "PHONE", title: "", content: "聊了报价和交期，下周再约时间细谈", occurredAt: 时(-d), createdAt: 时(-d) } });
        号of.set(c.id, c.name);
      }
    };
    const 名们 = (ids: readonly string[]) => ids.map((id) => 号of.get(id)).filter(Boolean).sort();

    for (const [叫, 几点] of [["当天提醒发过以后", "10:00"], ["当天提醒发出以前", "07:00"]] as const) {
      it(`冻结 13 天后选填错了（${叫}撤）：框里的位数、负责人当场收到的通知，和之后夜扫真收的一致`, async () => {
        await 备([5, 20, 25, 28, 29, 30, 35, 41, 42]);
        await 过一天(0);
        expect(await 开驻场暂缓(管, 乙, 日(0), 时(0))).toMatchObject({ ok: true });
        for (let n = 1; n < 13; n++) expect(名们(await 过一天(n))).toEqual([]);
        await 三态夜扫(点(13, "00:05"));
        if (几点 === "10:00") await 钟上三态提醒(点(13, "09:00"));
        const 看 = await 预览填错撤销(管, 乙, 日(0), 点(13, 几点));
        expect(await 快进()).toHaveLength(0); // 只看不发
        expect(await 撤驻场暂缓(管, 乙, 点(13, 几点), 日(0))).toMatchObject({ ok: true });
        const 发 = await 快进();
        expect(发.map((x) => x.userId)).toEqual([乙]);
        if (几点 === "07:00") await 钟上三态提醒(点(13, "09:00"));
        const 晚们 = [await 过一天(14), await 过一天(15)].map(名们);
        const 全 = 晚们.flat();
        expect(晚们[0].length).toBeGreaterThan(0);
        expect(全.length).toBeGreaterThanOrEqual(6);
        expect(看).toEqual({ ok: true, 影响: { 总数: 全.length, 最早日: 日(14), 最早数: 晚们[0].length } });
        expect(发[0].title).toContain(`${全.length} 位`);
        expect(发[0].body).toContain(日(14));
        for (const 名 of 号of.values()) expect(发[0].body.includes(`「${名}」`), 名).toBe(全.includes(名));
        // 早的那晚排在前面
        for (const 早 of 晚们[0]) for (const 晚 of 晚们[1]) expect(发[0].body.indexOf(`「${早}」`)).toBeLessThan(发[0].body.indexOf(`「${晚}」`));
      });
    }

    it("重复点、两人同时撤：只发一次；选已回岗不发", async () => {
      await 备([42]);
      await 过一天(0);
      await 开驻场暂缓(管, 乙, 日(0), 时(0));
      const 丁 = (await prisma.user.create({ data: { email: "丁", name: "丁", title: "", role: "ADMIN", password: "x" } })).id;
      await prisma.entMember.create({ data: { userId: 丁, bizRole: "director" } });
      const r = await Promise.all([撤驻场暂缓(管, 乙, 时(3), 日(0)), 撤驻场暂缓({ id: 丁, name: "丁" }, 乙, 时(3), 日(0))]);
      expect(r.filter((x) => x.ok)).toHaveLength(1);
      expect((await 撤驻场暂缓(管, 乙, 时(3), 日(0))).ok).toBe(false);
      expect(await 快进()).toHaveLength(1);
      await prisma.entNotice.deleteMany();
      await 开驻场暂缓(管, 乙, 日(0), 时(3));
      expect(await 撤驻场暂缓(管, 乙, 时(4))).toMatchObject({ ok: true });
      expect(await 快进()).toHaveLength(0);
    });

    it("没有受影响的客户：位数 0、不发通知；不是系统管理员、那一段已换掉：看不了", async () => {
      await 备([1, 2]);
      await 过一天(0);
      await 开驻场暂缓(管, 乙, 日(0), 时(0));
      expect(await 预览填错撤销(管, 乙, 日(0), 时(3))).toEqual({ ok: true, 影响: { 总数: 0, 最早日: null, 最早数: 0 } });
      expect(await 预览填错撤销({ id: 丙, name: "丙" }, 乙, 日(0), 时(3))).toMatchObject({ ok: false });
      expect(await 预览填错撤销(管, 乙, 日(-1), 时(3))).toMatchObject({ ok: false });
      expect(await 撤驻场暂缓(管, 乙, 时(3), 日(0))).toMatchObject({ ok: true });
      expect(await 快进()).toHaveLength(0);
    });

    /** 名下再放几位有同事在推项目的（到了那天夜扫不收） */
    const 挂同事项目 = async (第几天们: number[]) => {
      for (const d of 第几天们) await prisma.project.create({ data: { name: `项目${d}`, customerId: [...号of].find(([, 名]) => 名 === `客${d}`)![0], ownerId: 丙, creatorId: 丙, createdAt: 时(-300) } });
    };
    /** 冻结 13 天、当天提醒发过后选填错撤掉；再过 6 晚，看夜扫真收了谁 */
    const 冻结十三天再撤 = async () => {
      await 过一天(0);
      expect(await 开驻场暂缓(管, 乙, 日(0), 时(0))).toMatchObject({ ok: true });
      for (let n = 1; n <= 13; n++) await 过一天(n);
      const 看 = await 预览填错撤销(管, 乙, 日(0), 点(13, "10:00"));
      const 撤 = await 撤驻场暂缓(管, 乙, 点(13, "10:00"), 日(0));
      return { 看, 撤 };
    };

    it("部分被同事项目挡住（含还在即将回收的）、有交接中和等审批的：框里、通知、夜扫都不算他们", async () => {
      await 备([28, 29, 30, 31, 32, 35, 42]);
      await 挂同事项目([29, 35, 42]);
      const id = (d: number) => [...号of].find(([, 名]) => 名 === `客${d}`)![0];
      await prisma.entHandover.create({ data: { kind: "转让", fromUserId: 乙, toUserId: 丙, byUserId: 乙, customerIds: JSON.stringify([id(31)]) } });
      await prisma.entReleaseCap.create({ data: { userId: 乙, day: 日(0), kind: "customer", targetId: id(32), status: "待审批" } });
      const { 看, 撤 } = await 冻结十三天再撤();
      expect(撤).toMatchObject({ ok: true });
      const 晚们 = [await 过一天(14), await 过一天(15), await 过一天(16)].map(名们);
      expect(晚们.flat().sort()).toEqual(["客28", "客30"]);
      const 首 = 晚们.findIndex((x) => x.length);
      expect(看).toEqual({ ok: true, 影响: { 总数: 2, 最早日: 日(14 + 首), 最早数: 晚们[首].length } });
      const [发] = await 快进();
      expect(发.title).toContain("2 位");
      for (const 名 of 号of.values()) expect(发.body.includes(`「${名}」`), 名).toBe(["客28", "客30"].includes(名));
    });

    it("全被同事项目挡住：位数 0、不发通知、之后 6 晚一位都不收", async () => {
      await 备([29, 30]);
      await 挂同事项目([29, 30]);
      const { 看, 撤 } = await 冻结十三天再撤();
      expect(看).toEqual({ ok: true, 影响: { 总数: 0, 最早日: null, 最早数: 0 } });
      expect(撤).toEqual({ ok: true, 到期日: 日(14) });
      expect(await 快进()).toHaveLength(0);
      for (let n = 14; n < 20; n++) expect(名们(await 过一天(n))).toEqual([]);
    });

    it("同一天撤掉、按同一个开始日重设、再撤填错：第二次照样发", async () => {
      await 备([42]);
      await 过一天(0);
      await 开驻场暂缓(管, 乙, 日(0), 时(0));
      for (const 次 of [1, 2]) {
        expect(await 撤驻场暂缓(管, 乙, 时(3), 日(0))).toMatchObject({ ok: true });
        expect((await 撤驻场暂缓(管, 乙, 时(3), 日(0))).ok).toBe(false);
        expect(await 快进()).toHaveLength(次);
        if (次 === 1) expect(await 开驻场暂缓(管, 乙, 日(0), 时(3))).toMatchObject({ ok: true });
      }
    });

    it("通知没写成、位数没算出来：撤销照样成，结果里请系统管理员当面说一声；写成了不提示", async () => {
      await 备([42]);
      await 过一天(0);
      const 撤一次 = async () => {
        expect(await 开驻场暂缓(管, 乙, 日(0), 时(3))).toMatchObject({ ok: true });
        return 撤驻场暂缓(管, 乙, 时(3), 日(0));
      };
      const 错 = vi.spyOn(console, "error").mockImplementation(() => {}), 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
      const 写 = vi.spyOn(prisma.entNotice, "upsert").mockRejectedValue(new Error("写不进"));
      try {
        expect(await 撤一次()).toMatchObject({ ok: true, 提示: expect.stringContaining("没能通知到这位负责人，请当面说一声") });
        写.mockRestore();
        await 开驻场暂缓(管, 乙, 日(0), 时(3));
        读不出.开 = true;
        const r = await 撤驻场暂缓(管, 乙, 时(3), 日(0));
        读不出.开 = false;
        expect(r).toMatchObject({ ok: true, 提示: expect.stringContaining("没能通知到这位负责人，请当面说一声") });
        expect(await 快进()).toHaveLength(0);
      } finally { 读不出.开 = false; 写.mockRestore(); 错.mockRestore(); 警.mockRestore(); }
      expect(await 撤一次()).toEqual({ ok: true, 到期日: 日(14) });
      expect(await 快进()).toHaveLength(1);
    });

    it("客户名很长：正文放不下的并进「另有几位」，那行和末句都在，列出的加另有的等于总数", async () => {
      await 备(Array(41).fill(30));
      for (const id of 号of.keys()) await prisma.customer.update({ where: { id }, data: { name: "长".repeat(75) } });
      await 过一天(0);
      await 开驻场暂缓(管, 乙, 日(0), 时(0));
      expect(await 撤驻场暂缓(管, 乙, 时(13), 日(0))).toMatchObject({ ok: true });
      const [发] = await 快进();
      const 总 = Number(/，(\d+) 位客户/.exec(发.title)![1]);
      expect(总).toBe(41);
      const 另 = Number(/另有 (\d+) 位/.exec(发.body)?.[1]);
      expect((发.body.match(/「长+」/g) ?? []).length + 另).toBe(总);
      expect(发.body.length).toBeLessThanOrEqual(2000);
      expect(发.body.endsWith("以新设的为准")).toBe(true);
    });

    it("负责人已停用：改发他停用前的直属上级；没有上级的往上兜底，同「已回公海」那条", async () => {
      await 备([42]);
      await 过一天(0);
      for (const [上, 收] of [[丙, 丙], [null, 甲]] as const) {
        await prisma.entNotice.deleteMany();
        await prisma.user.update({ where: { id: 乙 }, data: { active: true } });
        await prisma.entMember.update({ where: { userId: 乙 }, data: { managerId: 上 } });
        expect(await 开驻场暂缓(管, 乙, 日(0), 时(3))).toMatchObject({ ok: true });
        await prisma.user.update({ where: { id: 乙 }, data: { active: false } });
        expect(await 撤驻场暂缓(管, 乙, 时(3), 日(0))).toEqual({ ok: true, 到期日: 日(14) });
        const 发 = await 快进();
        expect(发.map((x) => x.userId)).toEqual([收]);
        expect(发[0].title).toContain("停用账号");
        expect(发[0].body).toContain("「客42」");
        expect(发[0].body).toContain("请尽快到离职交接处理");
        expect(发[0].body).not.toContain("记一条有效沟通");
      }
    });

    it("[T-0898] 停用负责人没有直属上级：条线总管理打不开那位客户，不发给他，改发系统管理员", async () => {
      await setSetting((await import("@/lib/enterprise/rules-table")).规则.按组织看客户.key, true);
      await 备([42]);
      await 过一天(0);
      const 丁 = (await prisma.user.create({ data: { email: "丁", name: "丁", title: "", role: "SALES", password: "x" } })).id;
      await prisma.entMember.create({ data: { userId: 丁, bizRole: "director", line: "内贸" } });
      await prisma.customer.updateMany({ where: { salesOwnerId: 乙 }, data: { bizLine: "内贸" } });
      expect(await 开驻场暂缓(管, 乙, 日(0), 时(3))).toMatchObject({ ok: true });
      await prisma.user.update({ where: { id: 乙 }, data: { active: false } });
      expect(await 撤驻场暂缓(管, 乙, 时(3), 日(0))).toEqual({ ok: true, 到期日: 日(14) });
      expect((await 快进()).map((x) => x.userId)).toEqual([甲]);
    });

    it("[T-0892] 已到期、误选「已回岗」的那一段：能当填错去掉，天数不再算；重复点、页面旧的拒", async () => {
      const { 暂缓概览, 预览填错撤销, 某人的暂缓段们 } = await import("@/lib/enterprise/tri-state-onsite");
      for (const 种 of ["到期", "回岗"] as const) {
        await 开驻场暂缓(管, 乙, 日(0), 时(0));
        if (种 === "回岗") expect(await 撤驻场暂缓(管, 乙, 时(5))).toMatchObject({ ok: true });
        const n = 种 === "到期" ? 14 : 5;
        expect(某人的暂缓段们(await 读驻场暂缓(), 乙, undefined, 日(n))).toEqual([{ 起: 日(0), 止: 日(n) }]);
        expect(暂缓概览(await 读驻场暂缓(), 日(n))).toMatchObject([{ 态: 种 === "到期" ? "已到期" : "已撤销", userId: 乙 }]);
        expect((await 预览填错撤销(管, 乙, 日(0), 时(n), true)).ok).toBe(true);
        // 页面还当它在暂缓（别人先撤了 / 隔夜到期了）、开始日对不上、没权限：都拒
        expect((await 撤驻场暂缓(管, 乙, 时(n), 日(0))).ok).toBe(false);
        expect((await 撤驻场暂缓(管, 乙, 时(n), 日(1), false, true)).ok).toBe(false);
        expect((await 撤驻场暂缓({ id: 丙 }, 乙, 时(n), 日(0), false, true)).ok).toBe(false);
        expect(await 撤驻场暂缓(管, 乙, 时(n), 日(0), false, true)).toMatchObject({ ok: true });
        expect(await 读驻场暂缓()).toEqual({ 当前们: [], 历史: [] });
        expect((await 撤驻场暂缓(管, 乙, 时(n), 日(0), false, true)).ok).toBe(false);
      }
      // 还在暂缓的不走这条
      await 开驻场暂缓(管, 乙, 日(0), 时(0));
      expect((await 撤驻场暂缓(管, 乙, 时(3), 日(0), false, true)).ok).toBe(false);
    });

    it("页面隔夜没刷新：起日已过又没说原因的撤销拒掉、请刷新；当天开始的、还没开始的照撤", async () => {
      await 开驻场暂缓(管, 乙, 日(0), 时(0));
      const r = await 撤驻场暂缓(管, 乙, 时(1), undefined, true);
      expect(r).toMatchObject({ ok: false, error: expect.stringContaining("刷新") });
      expect((await 读驻场暂缓()).当前们[0].撤销日).toBeNull();
      expect(await 撤驻场暂缓(管, 乙, 时(0), undefined, true)).toMatchObject({ ok: true });
      await 开驻场暂缓(管, 丙, 日(2), 时(0));
      expect(await 撤驻场暂缓(管, 丙, 时(0), undefined, true)).toMatchObject({ ok: true });
    });
  });

  it("补设时到期日已近：到期前 2 天预告视为已发，补设那一刻 / 夜扫不补发预告；到期当天照常提醒", async () => {
    expect(await 开驻场暂缓(管, 乙, 日(-12), 时(0))).toMatchObject({ ok: true, 到期日: 日(2) });
    expect((await 读驻场暂缓()).当前们[0]).toMatchObject({ 预告已发: true, 免已定: true });
    await 三态夜扫(时(0));
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "tri-onsite-pre" } } })).toBe(0);
    await 三态夜扫(时(2));
    await 等通知推完();
    expect(await prisma.entNotice.count({ where: { dedupeKey: { startsWith: "tri-onsite-expire" } } })).toBe(1);
  });

  it("旧格式（单条 当前）兼容：读成只有一人，写回时改成 当前们；空值 / 存坏了当没有", async () => {
    const 旧条 = { userId: 乙, 起日: 日(0), 到期日: 日(14), 发起人Id: 甲, 撤销日: null, 续了几次: 0, 到期已提醒: false };
    expect(规整存档({ 当前: 旧条, 历史: [] }).当前们).toHaveLength(1);
    expect(规整存档({ 当前: null, 历史: [] }).当前们).toEqual([]);
    expect(规整存档(null).当前们).toEqual([]);
    expect(规整存档("坏").当前们).toEqual([]);
    await setSetting("entTriOnsiteHold", { 当前: 旧条, 历史: [] });
    expect(await 算(5)).toMatchObject({ 计时: false, 原因: "驻场暂缓" });
    expect(await 开驻场暂缓(管, 丙, 日(1), 时(0))).toMatchObject({ ok: true });
    const 行 = await prisma.setting.findUnique({ where: { key: "entTriOnsiteHold" } });
    const 存 = JSON.parse(行!.value);
    expect(存.当前们).toHaveLength(2);
    expect(存.当前).toBeUndefined();
  });

  it("只有系统管理员能打 / 撤 / 续：没设业务角色、普通销售都被拒", async () => {
    const 无角色 = (await prisma.user.create({ data: { email: "丁", name: "丁", title: "", role: "ADMIN", password: "x" } })).id;
    for (const me of [{ id: 乙, name: "乙" }, { id: 无角色, name: "丁" }]) {
      expect(await 开驻场暂缓(me, 乙, 日(0), 时(0))).toMatchObject({ ok: false });
    }
    await 开驻场暂缓(管, 乙, 日(0), 时(0));
    expect(await 撤驻场暂缓({ id: 乙, name: "乙" }, 乙, 时(1))).toMatchObject({ ok: false });
    expect(await 续驻场暂缓({ id: 乙, name: "乙" }, 乙, 时(1))).toMatchObject({ ok: false });
    expect(某人现在暂缓中(await 读驻场暂缓(), 日(2), 乙)?.userId).toBe(乙);
  });

  it("续 14 天：暂缓中续 = 到期日顺延 14 天；到期后续 = 从今天重新停表，中间恢复计时的几天照常算", async () => {
    await 开驻场暂缓(管, 乙, 日(0), 时(0));
    // 封顶：第 10 天续，新到期 = min(14 + 14, 10 + 14) = 24（剩余不超过 14 天）
    expect(await 续驻场暂缓(管, 乙, 时(10))).toMatchObject({ ok: true, 到期日: 日(24) });
    expect(await 算(23)).toMatchObject({ 计时: false });
    expect(await 算(24)).toMatchObject({ 计时: true, 第几天: 70 });
    // 到期后（第 33 天，恢复计时 9 天）再续：从第 33 天起再停 14 天
    expect(await 续驻场暂缓(管, 乙, 时(33))).toMatchObject({ ok: true, 到期日: 日(47) });
    expect(await 算(40)).toMatchObject({ 计时: false });
    expect(await 算(47)).toMatchObject({ 计时: true, 第几天: 70 + 9 });
  });

  it("续封顶：冻结期内续，新到期 = min(原到期 + 14, 今天 + 14)；已满 14 天再点（两个窗口连点）不叠", async () => {
    await 开驻场暂缓(管, 乙, 日(0), 时(0));
    // 开始当天剩 14 天，已满：拒绝，到期日不变、不记续次
    expect(await 续驻场暂缓(管, 乙, 时(0))).toMatchObject({ ok: false });
    expect((await 读驻场暂缓()).当前们[0]).toMatchObject({ 到期日: 日(14), 续了几次: 0 });
    expect(await 续驻场暂缓(管, 乙, 时(10))).toMatchObject({ ok: true, 到期日: 日(24) });
    // 同一天另一个窗口再点：已是今天 + 14，不再叠
    expect(await 续驻场暂缓(管, 乙, 时(10))).toMatchObject({ ok: false });
    expect((await 读驻场暂缓()).当前们[0]).toMatchObject({ 到期日: 日(24), 续了几次: 1 });
    // 隔两天再续：只补到今天 + 14
    expect(await 续驻场暂缓(管, 乙, 时(12))).toMatchObject({ ok: true, 到期日: 日(26) });
  });

  it("已到期的客户：到期后第 N 天续，之前靠冻结才没到期的客户不受影响名单里不出现；同一人第二次被打暂缓同理", async () => {
    // 客户进了待回收，靠第一段冻结才没到期：到第 20 天（冻结已结束 6 天）续，冻结的历史还在，仍不算已到期
    await 开三态(190);
    await prisma.entCustomerClock.create({ data: { customerId: 客户, state: "待回收", enteredDay: 日(-30), noticeCount: 3, lastNoticeDay: 日(-10) } });
    expect(await 算(0)).toMatchObject({ 计时: true, 第几天: 190 });
    await 开驻场暂缓(管, 乙, 日(0), 时(0));
    expect((await 读驻场暂缓()).当前们[0]?.不受影响ids).toEqual([]);
    // 第 20 天：冻结 14 天后走了 6 天 = 第 196 天，没到期（不算冻结会是第 210 天，该进公海）
    expect(await 算(20)).toMatchObject({ 计时: true, 第几天: 196 });
    expect(await 算(20)).toMatchObject({ 计时: true, 状态: expect.not.stringMatching(/^该进公海$/) });
    expect(await 续驻场暂缓(管, 乙, 时(20))).toMatchObject({ ok: true, 到期日: 日(34) });
    expect((await 读驻场暂缓()).当前们[0]?.不受影响ids).toEqual([]);
    // 撤销后同一人第二次被打暂缓：前两段历史照样算冻结
    await 撤驻场暂缓(管, 乙, 时(25));
    await 开驻场暂缓(管, 乙, 日(30), 时(30));
    expect((await 读驻场暂缓()).当前们[0]?.不受影响ids).toEqual([]);
  });

  it("无效 / 公海客户挂着原负责人：不被「驻场暂缓」筛出，也不标驻场暂缓", async () => {
    const 规则们 = await 生效组织规则();
    const 无效 = (await prisma.customer.create({ data: { name: "无效客户", phone: "", salesOwnerId: 乙, poolInvalidAt: new Date(), createdAt: new Date(`${日(-400)}T00:00:00+08:00`), contacts: { create: { name: "联系人四", phone: "13800000004", isPrimary: true } } } })).id;
    await 开驻场暂缓(管, 乙, 今天, new Date());
    const 条件 = await 三态筛选条件("驻场暂缓", 日(0));
    expect(await prisma.customer.findMany({ where: 条件 ?? {}, select: { id: true } })).toEqual([{ id: 客户 }]);
    const 标 = await 三态标们([{ id: 客户, salesOwnerId: 乙, 在公海: false }, { id: 无效, salesOwnerId: 乙, 在公海: false }, { id: "公海客户", salesOwnerId: 乙, 在公海: true }], 规则们.三态, 今天);
    expect(标[客户]).toEqual({ 态: "驻场暂缓" });
    expect(标[无效]).toBeUndefined();
    expect(标["公海客户"]).toBeUndefined();
  });

  it("入口：列表标签、状态筛选、详情状态条都读暂缓；撤销后回到真实状态，别人不受影响", async () => {
    const 规则们 = await 生效组织规则();
    const 他 = (await prisma.customer.create({ data: { name: "客户乙", phone: "", salesOwnerId: 丙, createdAt: new Date(`${日(-400)}T00:00:00+08:00`), contacts: { create: { name: "联系人二", phone: "13800000002", isPrimary: true } } } })).id;
    await 开驻场暂缓(管, 乙, 今天, new Date());
    const 标 = await 三态标们([{ id: 客户, salesOwnerId: 乙, 在公海: false }, { id: 他, salesOwnerId: 丙, 在公海: false }], 规则们.三态, 今天);
    expect(标[客户]).toEqual({ 态: "驻场暂缓" });
    expect(三态标字(标[客户])).toBe("驻场暂缓");
    expect(标[他]).toBeUndefined();
    expect(await 三态筛选条件("驻场暂缓")).toEqual({ salesOwnerId: { in: [乙] }, pool: { is: null }, poolInvalidAt: null });
    const 条 = await 读三态条(管, 客户);
    expect(条).toMatchObject({ 状态: "驻场暂缓", 按钮们: [] });
    expect(await 读三态条(管, 他)).toBeNull();
    await 撤驻场暂缓(管, 乙, new Date());
    expect(await 三态筛选条件("驻场暂缓")).toEqual({ salesOwnerId: { in: [] }, pool: { is: null }, poolInvalidAt: null });
    expect(await 读三态条(管, 客户)).toBeNull();
    expect((await 三态标们([{ id: 客户, salesOwnerId: 乙, 在公海: false }], 规则们.三态, 今天))[客户]).toBeUndefined();
  });
});
