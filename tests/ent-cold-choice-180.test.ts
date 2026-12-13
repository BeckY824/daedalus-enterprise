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
import { 冷项目三选一开关, 读三选一卡, 冷项目继续跟, 三选一天 } from "@/lib/enterprise/cold-choice";

const 天 = 86_400_000;
const 固定毫秒 = 1_760_000_000_000;
const 北京零点 = Math.floor((固定毫秒 + 8 * 3600_000) / 天) * 天 - 8 * 3600_000;
const 基 = 北京零点 + 8 * 3600_000 + 10 * 60_000;
const 过 = (n: number) => new Date(基 + n * 天);
const 档 = 默认三态规则.冷项目;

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

  it("天数走组织规则配置：改成 40 天就在第 40 天出卡", async () => {
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-1)) }, 三态: { ...默认三态规则, 开: true, 冷项目: { 标冷: 30, 抄上级: 35, 三选一: 40, 推总管理: 50 } } });
    invalidateSettingsCache();
    expect(await 读三选一卡(项目, 乙, 过(39))).toBeNull();
    expect(await 读三选一卡(项目, 乙, 过(40))).not.toBeNull();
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
    await prisma.entProjectCold.create({ data: { projectId: 项目, coldDay: "2000-01-01", deferCount: 3 } });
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
