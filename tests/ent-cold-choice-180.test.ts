/**
 * 1213A-cold180 冷项目三选一（lib/enterprise/cold-choice.ts）：开关、出卡天数、继续跟次数、并发、跳过条件。
 * 时间：固定 epoch 毫秒常量推出的北京日 + 相对天数；起算日 = 基前 1 天，项目建档在基当天（没有更晚动静），所以 现在 = 过(d) 时没动静天数 = d。不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { beijingDay } from "@/lib/business-clock";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 注入开关读取 } from "@/lib/capability";
import { 驻场暂缓键 } from "@/lib/enterprise/tri-state-onsite";
import { 三选一放回状态 } from "@/lib/enterprise/release-cap";
import { 冷项目三选一开关, 读三选一卡, 冷项目继续跟 } from "@/lib/enterprise/cold-choice";
import { 冷项目新天数 } from "@/lib/enterprise/cold-days";

const 天 = 86_400_000;
const 固定毫秒 = 1_760_000_000_000;
const 北京零点 = Math.floor((固定毫秒 + 8 * 3600_000) / 天) * 天 - 8 * 3600_000;
const 基 = 北京零点 + 8 * 3600_000 + 10 * 60_000;
const 过 = (n: number) => new Date(基 + n * 天);
const 档 = 冷项目新天数;
/** 每次都是在卡出的当天选，下次出卡 = 档 + 30 × 已选次数（选那天的天数 + 30 的特例） */
const 三选一天 = (d: { 三选一: number }, n: number) => d.三选一 + 30 * n;

let 乙: string, 甲: string, 客户: string, 项目: string, 还原: (() => void) | null;
type 用户 = NonNullable<Awaited<ReturnType<typeof prisma.user.findUnique>>>;
const 人 = async (id: string) => (await prisma.user.findUniqueOrThrow({ where: { id } })) as 用户;
const 开 = (v: boolean | undefined) => { 还原?.(); 还原 = 注入开关读取((k) => ((k as string) === 冷项目三选一开关 ? v : undefined)); };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = (await prisma.user.create({ data: { email: "b", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  甲 = (await prisma.user.create({ data: { email: "a", name: "甲", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales", line: "内贸" } });
  await prisma.entMember.create({ data: { userId: 甲, bizRole: "sales", line: "内贸" } });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 乙, createdAt: 过(-60) } })).id;
  await prisma.entCustomerClock.create({ data: { customerId: 客户, state: "活跃", enteredDay: beijingDay(过(-1)) } });
  项目 = (await prisma.project.create({ data: { id: "cold-p1", name: "线索", customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: 过(0) } })).id;
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-1)) }, 三态: { ...默认三态规则, 开: true } });
  开(true);
});
afterEach(() => {
  还原?.(); 还原 = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("冷项目三选一：开关与出卡", () => {
  it("开关没设 / 关：不出卡，继续跟被拒，没有写 EntProjectCold", async () => {
    for (const v of [undefined, false]) {
      开(v);
      expect(await 读三选一卡(项目, 乙, 过(档.三选一 + 5))).toBeNull();
      const r = await 冷项目继续跟(await 人(乙), 项目, 过(档.三选一 + 5));
      expect(r.ok).toBe(false);
      expect(await prisma.entProjectCold.count()).toBe(0);
    }
  });

  it("端点含：没动静 三选一天-1 不出卡，三选一天 出卡；只负责人本人能选，别人只读", async () => {
    expect(await 读三选一卡(项目, 乙, 过(档.三选一 - 1))).toBeNull();
    const 卡 = await 读三选一卡(项目, 乙, 过(档.三选一));
    expect(卡).toMatchObject({ 天: 档.三选一, 已顺延: 0, 能继续跟: true, 抄总管理: false, 能选: true });
    expect((await 读三选一卡(项目, 甲, 过(档.三选一)))?.能选).toBe(false);
    const 别 = await 冷项目继续跟(await 人(甲), 项目, 过(档.三选一));
    expect(别.ok).toBe(false);
    expect(await prisma.entProjectCold.count()).toBe(0);
  });

  it("开着时天数只认 cold-days.ts 那一处：组织规则里改成 40 天也是第 43 天才出卡", async () => {
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-1)) }, 三态: { ...默认三态规则, 开: true, 冷项目: { 标冷: 30, 抄上级: 35, 三选一: 40, 推总管理: 50 } } });
    invalidateSettingsCache();
    expect(await 读三选一卡(项目, 乙, 过(40))).toBeNull();
    expect(await 读三选一卡(项目, 乙, 过(档.三选一 - 1))).toBeNull();
    expect(await 读三选一卡(项目, 乙, 过(档.三选一))).not.toBeNull();
  });
});

describe("冷项目三选一：继续跟", () => {
  it("每次顺延 30 天，第 3 次后到下一档只剩结束 / 放回并抄总管理，第 4 次被拒", async () => {
    const 我 = await 人(乙);
    for (let n = 0; n < 3; n++) {
      const 到 = 三选一天(档, n);
      const r = await 冷项目继续跟(我, 项目, 过(到));
      expect(r).toEqual({ ok: true, 已顺延: n + 1 });
      expect(await 读三选一卡(项目, 乙, 过(到))).toBeNull(); // 选完卡立刻消失
      expect(await 读三选一卡(项目, 乙, 过(到 + 29))).toBeNull();
    }
    const 末 = await 读三选一卡(项目, 乙, 过(三选一天(档, 3)));
    expect(末).toMatchObject({ 已顺延: 3, 能继续跟: false, 抄总管理: true });
    const 拒 = await 冷项目继续跟(我, 项目, 过(三选一天(档, 3)));
    expect(拒.ok).toBe(false);
    expect((await prisma.entProjectCold.findUnique({ where: { projectId: 项目 } }))?.deferCount).toBe(3);
  });

  it("每一步留痕：审计一行一次，带负责人和线", async () => {
    await 冷项目继续跟(await 人(乙), 项目, 过(档.三选一));
    const 行们 = await prisma.auditLog.findMany({ where: { entity: "Project", entityId: 项目 } });
    expect(行们.filter((r) => r.summary.startsWith("冷项目三选一：")).length).toBe(1);
    expect(JSON.parse(行们.find((r) => r.summary.startsWith("冷项目三选一："))!.detail ?? "{}")).toMatchObject({ 三选一: "继续跟", 负责人: 乙 });
  });

  it("并发：同一时刻点两次只算一次", async () => {
    const 我 = await 人(乙);
    const 二 = await Promise.all([冷项目继续跟(我, 项目, 过(档.三选一)), 冷项目继续跟(我, 项目, 过(档.三选一))]);
    expect(二.filter((r) => r.ok).length).toBe(1);
    expect((await prisma.entProjectCold.findUnique({ where: { projectId: 项目 } }))?.deferCount).toBe(1);
  });

  it("按冷一轮计：旧轮的次数不带到新一轮（coldDay 对不上从 0 起）", async () => {
    await prisma.entProjectCold.create({ data: { projectId: 项目, coldDay: "2000-01-01", deferCount: 3, deferNext: 档.三选一 + 30 * 3 } });
    const 卡 = await 读三选一卡(项目, 乙, 过(档.三选一));
    expect(卡).toMatchObject({ 已顺延: 0, 能继续跟: true });
  });
});

describe("冷项目三选一：不出卡的情况", () => {
  const 满 = 过(档.三选一 + 1);
  it("项目已结束 / 已成单 / 在公海 / 已删", async () => {
    for (const data of [{ result: "无效" }, { result: "成交" }, { pooledAt: 过(1) }]) {
      await prisma.project.update({ where: { id: 项目 }, data });
      expect(await 读三选一卡(项目, 乙, 满)).toBeNull();
      expect((await 冷项目继续跟(await 人(乙), 项目, 满)).ok).toBe(false);
      await prisma.project.update({ where: { id: 项目 }, data: { result: null, pooledAt: null } });
    }
    expect(await 读三选一卡(项目, 乙, 满)).not.toBeNull();
    await prisma.project.update({ where: { id: 项目 }, data: { deletedAt: 过(1) } });
    expect(await 读三选一卡(项目, 乙, 满)).toBeNull();
  });

  it("客户已在公海 / 已删 / 钟不活跃", async () => {
    await prisma.entCustomerClock.update({ where: { customerId: 客户 }, data: { state: "沉睡" } });
    expect(await 读三选一卡(项目, 乙, 满)).toBeNull();
    await prisma.entCustomerClock.update({ where: { customerId: 客户 }, data: { state: "活跃" } });
    await prisma.customer.update({ where: { id: 客户 }, data: { deletedAt: 过(1) } });
    expect(await 读三选一卡(项目, 乙, 满)).toBeNull();
  });

  it("负责人已停用（账号 active = false）：不出卡，由原直属上级安排", async () => {
    await prisma.user.update({ where: { id: 乙 }, data: { active: false } });
    expect(await 读三选一卡(项目, 乙, 满)).toBeNull();
  });

  it("项目有更晚的动静（换节点）后天数归零，卡消失", async () => {
    await prisma.projectNodeLog.create({ data: { projectId: 项目, userId: 乙, kind: "node", at: 过(档.三选一), toPhase: "线索", toNode: "初步接触" } });
    expect(await 读三选一卡(项目, 乙, 过(档.三选一))).toBeNull();
  });
});

describe("继续跟：从选的那天起推满 30 天（deferNext = 选那天的没动静天数 + 30）", () => {
  const 旁表 = () => prisma.entProjectCold.findUniqueOrThrow({ where: { projectId: 项目 } });
  it("第 215 天选 → 第 244 天不出、第 245 天出（不是 档 + 30）", async () => {
    expect(await 冷项目继续跟(await 人(乙), 项目, 过(215))).toEqual({ ok: true, 已顺延: 1 });
    expect((await 旁表()).deferNext).toBe(245);
    expect(await 读三选一卡(项目, 乙, 过(244))).toBeNull();
    expect(await 读三选一卡(项目, 乙, 过(245))).toMatchObject({ 已顺延: 1, 能继续跟: true, 还剩: 2 });
  });
  it("第 300 天选只扣 1 次（不是补扣几次），下次 330", async () => {
    expect(await 冷项目继续跟(await 人(乙), 项目, 过(300))).toEqual({ ok: true, 已顺延: 1 });
    const 行 = await 旁表();
    expect([行.deferCount, 行.deferNext]).toEqual([1, 330]);
    expect(await 读三选一卡(项目, 乙, 过(329))).toBeNull();
    expect((await 读三选一卡(项目, 乙, 过(330)))?.已顺延).toBe(1);
  });
  it("正好踩档那天（第 43 天）选 → 第 73 天出，同老口径", async () => {
    await 冷项目继续跟(await 人(乙), 项目, 过(档.三选一));
    expect(await 读三选一卡(项目, 乙, 过(档.三选一 + 29))).toBeNull();
    expect((await 读三选一卡(项目, 乙, 过(档.三选一 + 30)))?.已顺延).toBe(1);
  });
  it("两个标签页先后各点一次只扣一次：第二次回「刚刚已经选过了」，不回「不用三选一」", async () => {
    const 我 = await 人(乙);
    expect((await 冷项目继续跟(我, 项目, 过(215))).ok).toBe(true);
    const 二 = await 冷项目继续跟(我, 项目, 过(215));
    expect(二).toEqual({ ok: false, error: "刚刚已经选过了，刷新看看" });
    expect((await 旁表()).deferCount).toBe(1);
  });
  it("一轮冷结束照旧清零：之后挂了沟通、再冷到点，次数从 0 起、起点回到组织规则的天数", async () => {
    await 冷项目继续跟(await 人(乙), 项目, 过(215));
    await prisma.projectNodeLog.create({ data: { projectId: 项目, userId: 乙, kind: "node", at: 过(230), toPhase: "线索", toNode: "初步接触" } });
    expect(await 读三选一卡(项目, 乙, 过(230 + 档.三选一 - 1))).toBeNull();
    expect(await 读三选一卡(项目, 乙, 过(230 + 档.三选一))).toMatchObject({ 已顺延: 0, 天: 档.三选一 });
  });
  it("换负责人：剩余次数接着算，不重给（次数按项目存，不按人）", async () => {
    await 冷项目继续跟(await 人(乙), 项目, 过(档.三选一));
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 甲 } });
    const 卡 = await 读三选一卡(项目, 甲, 过(档.三选一 + 30));
    expect(卡).toMatchObject({ 已顺延: 1, 还剩: 2, 能选: true });
    expect(await 冷项目继续跟(await 人(甲), 项目, 过(档.三选一 + 30))).toEqual({ ok: true, 已顺延: 2 });
    expect((await 旁表()).deferCount).toBe(2);
  });
});

describe("卡：驻场暂缓 / 离职交接中不出（和汇总同一判断）", () => {
  it("客户负责人驻场暂缓中：不出卡；暂缓过了照出", async () => {
    await setSetting(驻场暂缓键, { 当前: { userId: 乙, 起日: beijingDay(过(30)), 到期日: beijingDay(过(档.三选一 + 5)), 发起人Id: 乙, 撤销日: null, 续了几次: 0, 到期已提醒: false, 免已定: true, 不受影响ids: [] }, 历史: [] });
    invalidateSettingsCache();
    expect(await 读三选一卡(项目, 乙, 过(档.三选一))).toBeNull();
    // 暂缓 18 天（第 30 至 48 天）把项目起点顺延 18 天：暂缓结束后第 54 天只冷了 37 天，到第 60 天（17 + 43）才出卡
    expect(await 读三选一卡(项目, 乙, 过(档.三选一 + 11))).toBeNull();
    expect(await 读三选一卡(项目, 乙, 过(59))).toBeNull();
    expect(await 读三选一卡(项目, 乙, 过(60))).not.toBeNull();
  });
  it("客户在离职交接中（待确认）：不出卡", async () => {
    await prisma.entHandover.create({ data: { kind: "离职", fromUserId: 乙, toUserId: 甲, byUserId: 甲, way: "全部", customerIds: JSON.stringify([客户]), status: "待确认" } });
    expect(await 读三选一卡(项目, 乙, 过(档.三选一))).toBeNull();
  });
});

describe("卡：结束后按成交客户算的提示（E-909）", () => {
  const 订单 = (result: string | null) => prisma.project.create({ data: { name: "订单", customerId: 客户, ownerId: 乙, creatorId: 乙, phase: "订单", node: "签约", result, createdAt: 过(-30) } });
  it("这是名下最后一个没结束的项目、客户又曾有订单做完：写 N 天（N = 组织规则 成交 活跃段）", async () => {
    await 订单("成交");
    expect((await 读三选一卡(项目, 乙, 过(档.三选一)))?.结束后成交天).toBe(默认三态规则.成交.活跃段);
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-1)) }, 三态: { ...默认三态规则, 开: true, 成交: { 活跃段: 400 } } });
    invalidateSettingsCache();
    expect((await 读三选一卡(项目, 乙, 过(档.三选一)))?.结束后成交天).toBe(400);
  });
  it("没有做完的订单 / 名下还有别的没结束的项目 / 客户已记成交：不写", async () => {
    expect((await 读三选一卡(项目, 乙, 过(档.三选一)))?.结束后成交天).toBeNull();
    await 订单("成交");
    const 另 = await prisma.project.create({ data: { name: "另一个", customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: 过(0) } });
    expect((await 读三选一卡(项目, 乙, 过(档.三选一)))?.结束后成交天).toBeNull();
    await prisma.project.update({ where: { id: 另.id }, data: { result: "无效" } });
    expect((await 读三选一卡(项目, 乙, 过(档.三选一)))?.结束后成交天).not.toBeNull();
    await prisma.entCustomerClock.update({ where: { customerId: 客户 }, data: { dealDay: beijingDay(过(-5)) } });
    expect((await 读三选一卡(项目, 乙, 过(档.三选一)))?.结束后成交天).toBeNull();
  });
});

describe("放回台账与事务复核", () => {
  it("事务里核：负责人换了人 / 旁表变了 / 读卡后有新动静，都不放回；没变时放回并记一行「三选一放回」且不占今日额度", async () => {
    const { 三选一放回复核 } = await import("@/lib/enterprise/cold-choice-release");
    const 读于 = 过(档.三选一);
    const 快照 = { 读于, 轮: null };
    expect(await 三选一放回复核(prisma, 乙, 项目, 快照)).toBeNull();
    expect(await 三选一放回复核(prisma, 甲, 项目, 快照)).toContain("换了负责人");
    await prisma.entProjectCold.create({ data: { projectId: 项目, coldDay: "x", deferCount: 1, deferNext: 210 } });
    expect(await 三选一放回复核(prisma, 乙, 项目, 快照)).toContain("处理过");
    await prisma.entProjectCold.delete({ where: { projectId: 项目 } });
    await prisma.projectNodeLog.create({ data: { projectId: 项目, userId: 乙, kind: "node", at: new Date(读于.getTime() + 1000), toPhase: "线索", toNode: "初步接触" } });
    expect(await 三选一放回复核(prisma, 乙, 项目, 快照)).toContain("新动静");
    expect(三选一放回状态).toBe("三选一放回");
  });

  it("三选一放回成功：台账一行「三选一放回」、今日已用不计、退回记录算进条数；事务外放回走原样", async () => {
    const { 放回公海 } = await import("@/lib/project/db");
    const { 今日已用, 退回记录 } = await import("@/lib/enterprise/release-cap");
    await prisma.contact.create({ data: { customerId: 客户, name: "联", phone: "13900000001", isPrimary: true } });
    const r = await 放回公海(await 人(乙), 项目, null, { 跳过限额: true, 三选一: { 读于: 过(档.三选一), 轮: null } });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const 行们 = await prisma.entReleaseCap.findMany({ where: { targetId: 项目 } });
    expect(行们.map((x) => [x.userId, x.kind, x.status])).toEqual([[乙, "project", 三选一放回状态]]);
    expect(await 今日已用(prisma, 乙, new Date())).toBe(0);
    expect((await 退回记录(30, new Date())).find((x) => x.userId === 乙)).toMatchObject({ 条数: 1, 项目: 1 });
  });
});
