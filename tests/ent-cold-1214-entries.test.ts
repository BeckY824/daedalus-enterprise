/**
 * 冷项目返工（1214A）：换负责人「从接手那天重新数、继续跟次数归 0」四个入口各一条（走真动作，不直接写表）：
 * 转让（assignSalesOwner → 接手人确认交接）、单个项目领取（领取项目）、整包分配（分配公海项目）、离职交接（交接客户 → 确认交接）；
 * 第 3 次转让不归零、超时轮转不归零、撤销转让还原；负责人停用时直属上级收「已停用，请安排跟进」、不重复收抄送。
 * 用注入时钟，日期从 基 往后推，不写日历日期
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { beijingDay } from "@/lib/business-clock";
import { 读冷项目们 } from "@/lib/enterprise/tri-state-detail";
import { 加天 } from "@/lib/enterprise/tri-state";
import { 读组织 } from "@/lib/enterprise/org";
import { 默认组织规则, 默认三态规则, type 组织规则 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 注入开关读取 } from "@/lib/capability";
import { 冷项目新口径开关, 冷项目新口径开着 } from "@/lib/enterprise/cold-days";
import { 冷项目分档 } from "@/lib/enterprise/cold-project-remind";
import { 本轮三选一 } from "@/lib/enterprise/cold-choice";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { assignSalesOwner, 撤销改负责人 } from "@/app/(app)/customers/actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 领取项目 } from "@/app/(app)/projects/actions";
import { 分配公海项目 } from "@/app/(app)/pool/actions";
import { 交接客户 } from "@/app/(app)/projects/handover/actions";
import { 系统, 超时自动转理由 } from "@/lib/project/timeout";

const 基 = 加天(beijingDay(new Date(0)), 40000);
const 日 = (n: number) => 加天(基, n);
const 时 = (n: number, hm = "10:00") => new Date(`${日(n)}T${hm}:00+08:00`);
const 套 = { 沉睡: 90, 待回收: 200, 进公海: 20 };
const 规则: 组织规则 = { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 基 }, 三态: { ...默认三态规则, 开: true, 内贸: 套, 外贸: 套 } };

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管: 人, 销管: 人, 乙: 人, 丙: 人, 客户: string, 项目: string, 还原: (() => void) | null;
const 造人 = async (key: string, role: string, bizRole: string, managerId?: string, 线: string | null = "内贸"): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(线 ? { line: 线 } : {}), ...(managerId ? { managerId } : {}) } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 现 = (n: number) => vi.setSystemTime(时(n));
/** 库里 @default(now()) 走真实时钟、不跟注入时钟：动作写完把这次真写的换人痕（时刻早于所有注入时刻的）挪到注入的那一刻，其余不动 */
const 校时 = async (n: number) => {
  await prisma.projectNodeLog.updateMany({ where: { projectId: 项目, kind: { in: ["transfer", "pool-claim"] }, at: { lt: 时(-5) } }, data: { at: 时(n) } });
  await prisma.customerOwnerLog.updateMany({ where: { customerId: 客户, at: { lt: 时(-5) } }, data: { at: 时(n) } });
};

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  现(0);
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "ADMIN", "director", undefined, null);
  销管 = await 造人("mgr", "SALES", "sales_mgr");
  乙 = await 造人("yi", "SALES", "sales", 销管.id);
  丙 = await 造人("bing", "SALES", "sales", 销管.id);
  客户 = (await prisma.customer.create({ data: { name: "测试客户", phone: "13800000001", salesOwnerId: 乙.id, createdAt: 时(-10) } })).id;
  项目 = (await prisma.project.create({ data: { name: "线索", customerId: 客户, ownerId: 乙.id, creatorId: 乙.id, phase: "线索", createdAt: 时(0) } })).id;
  await prisma.entCustomerClock.create({ data: { customerId: 客户, state: "活跃", enteredDay: 日(-1) } });
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", 规则);
  invalidateSettingsCache();
  还原 = 注入开关读取((k) => ((k as string) === 冷项目新口径开关 ? true : undefined));
});
afterEach(() => { 还原?.(); 还原 = null; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

/** 这一轮的继续跟标记：旧一轮的动静日 = 日(0)，已继续跟 2 次 */
const 标旧轮 = () => prisma.entProjectCold.upsert({ where: { projectId: 项目 }, create: { projectId: 项目, coldDay: 日(0), deferCount: 2, deferNext: 73, level: 0 }, update: { coldDay: 日(0), deferCount: 2, deferNext: 73 } });
const 次数 = async (n: number) => {
  const x = (await 读冷项目们([项目], 时(n)))[项目];
  const 轮 = await prisma.entProjectCold.findUnique({ where: { projectId: 项目 } });
  return { x, n: x ? 本轮三选一({ 三选一: 43 }, 轮, x.天, 时(n), x.动静日).n : null };
};
const 归零了 = async (接手日: number) => {
  expect((await 次数(接手日 + 20)).x).toBeUndefined();            // 从接手那天数，第 20 天还没到 21
  const { x, n } = await 次数(接手日 + 21);
  expect(x).toMatchObject({ 天: 21, 动静日: 日(接手日) });
  expect(n).toBe(0);                                              // 继续跟次数归 0
};
const 没归零 = async (接手日: number) => {
  const { x, n } = await 次数(接手日 + 20);
  expect(x).toMatchObject({ 天: 参天(接手日 + 20), 动静日: 日(0) });
  expect(n).toBe(2);
};
const 参天 = (n: number) => n; // 项目 day 0 起没动静，第 n 天 = n 天

/** 四个换负责人的入口（都走真动作，在第 40 天做完、丙成了负责人、换人痕校到第 40 天） */
const 入口们: Record<string, () => Promise<void>> = {
  转让: async () => {
    现(40);
    expect((await 以(总管, () => assignSalesOwner([客户], 丙.id, null, undefined, { 说明: "测试原因" }))).ok).toBe(true);
    const h = await prisma.entHandover.findFirst({ where: { status: "待确认" } });
    if (h) expect(await 以(丙, () => 确认交接(h.id))).toMatchObject({ ok: true });
  },
  单个项目领取: async () => {
    await prisma.project.update({ where: { id: 项目 }, data: { pooledAt: new Date(), ownerId: "" } });
    现(40);
    expect(await 以(丙, () => 领取项目(项目))).toMatchObject({ ok: true });
  },
  整包分配: async () => {
    await prisma.customerPool.create({ data: { customerId: 客户, reason: "手动" } });
    await prisma.project.update({ where: { id: 项目 }, data: { pooledAt: new Date(), ownerId: "" } });
    现(40);
    expect(await 以(总管, () => 分配公海项目([项目], 丙.id))).toMatchObject({ ok: true });
  },
  离职交接: async () => {
    现(40);
    await prisma.user.update({ where: { id: 乙.id }, data: { active: false } });
    expect((await 以(总管, () => 交接客户(乙.id, 客户, 丙.id))).ok).toBe(true);
    const h = await prisma.entHandover.findFirstOrThrow({ where: { status: "待确认" } });
    expect(await 以(丙, () => 确认交接(h.id))).toMatchObject({ ok: true });
  },
};
const 做 = async (名: keyof typeof 入口们) => {
  await 标旧轮();
  await 入口们[名]();
  expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目 } })).ownerId).toBe(丙.id);
  await 校时(40);
};

describe("1214A 冷项目：换负责人四个入口，从接手那天重新数、继续跟次数归 0", () => {
  it("开关开着（前提）", () => { expect(冷项目新口径开着()).toBe(true); });
  for (const 名 of Object.keys(入口们)) {
    it(`${名}：接手那天起重新数、继续跟次数归 0`, async () => { await 做(名); await 归零了(40); });
  }
});

describe("1214A 冷项目：开关关着，四个入口和改前一样（不归零、天数照旧老口径）", () => {
  beforeEach(() => { 还原?.(); 还原 = 注入开关读取(() => false); });
  for (const 名 of Object.keys(入口们)) {
    it(`${名}：关着，换负责人不挪动静日（第 100 天仍按第 0 天算）`, async () => {
      expect(冷项目新口径开着()).toBe(false);
      await 做(名);
      expect((await 读冷项目们([项目], 时(100)))[项目]).toMatchObject({ 天: 100, 动静日: 日(0) });
    });
  }
  it("关着：沉睡客户名下的项目不出提醒（老口径要客户钟活跃）", async () => {
    await prisma.entCustomerClock.update({ where: { customerId: 客户 }, data: { state: "沉睡" } });
    const m = await 冷项目分档(await 读组织(), await 生效组织规则(), 时(默认三态规则.冷项目.标冷), 1);
    expect(m.get(乙.id)).toBeUndefined();
  });
  it("关着：负责人停用，直属上级在抄上级那天收的仍是普通「抄送你」行，不是「已停用」代收行", async () => {
    await prisma.user.update({ where: { id: 乙.id }, data: { active: false } });
    invalidateSettingsCache();
    // 关着的老节奏是每 7 天一次、起点随项目：连看抄上级那天起的 7 天，抄送行至少出一回（老口径不走「已停用」那一行的改写）
    let 上级 = 0;
    for (let i = 0; i < 7; i++) 上级 += (await 冷项目分档(await 读组织(), await 生效组织规则(), 时(默认三态规则.冷项目.抄上级 + i), 1)).get(销管.id)?.上级.length ?? 0;
    expect(上级).toBeGreaterThanOrEqual(1);
  });
});

describe("1214A 冷项目：不归零的情况和撤销", () => {
  it("同一客户 12 个月内第 3 次转让：不归零，继续跟次数照旧", async () => {
    // 前两次转让的历史（客户那边的记录）；第 3 次走真动作
    for (const n of [10, 20]) await prisma.customerOwnerLog.create({ data: { customerId: 客户, userId: 总管.id, at: 时(n), kind: "assign", fromOwnerId: 乙.id, toOwnerId: 乙.id, clockReset: true } });
    await 标旧轮();
    现(40);
    const r = await 以(总管, () => assignSalesOwner([客户], 丙.id, null, undefined, { 说明: "测试原因" }));
    expect(r.ok).toBe(true);
    const h = await prisma.entHandover.findFirst({ where: { status: "待确认" } });
    if (h) await 以(丙, () => 确认交接(h.id));
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目 } })).ownerId).toBe(丙.id);
    await 校时(40);
    await 没归零(40);
  });

  it("超时自动轮转：不归零", async () => {
    await 标旧轮();
    现(40);
    // 超时轮转是定时任务写的痕（操作人 = 系统，理由带超时自动转）；这里直接放这行痕，核「不归零」的判定
    await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 丙.id } });
    await prisma.projectNodeLog.create({ data: { projectId: 项目, userId: 系统.id, kind: "transfer", fromOwnerId: 乙.id, toOwnerId: 丙.id, reason: 超时自动转理由, at: 时(40), fromPhase: "线索", fromNode: "", toPhase: "线索", toNode: "" } });
    await 没归零(40);
  });

  it("撤销转让：撤销后动静日回到原来的，不留归零", async () => {
    await 标旧轮();
    现(40);
    const r = await 以(销管, () => assignSalesOwner([客户], 丙.id, null, undefined, { 说明: "测试原因" }));
    if (!r.ok) throw new Error(r.error);
    expect(r.交接中 ?? 0).toBe(0); // 直接生效的才有撤销
    await 校时(40);
    await 归零了(40); // 转完确实归零了
    vi.setSystemTime(时(40, "10:30")); // 撤销有时限：就在转完后半小时撤
    const u = await 以(销管, () => 撤销改负责人(r.原值 ?? [], 丙.id, JSON.parse(JSON.stringify(r.带过来 ?? null))));
    if (!u.ok) throw new Error(u.error);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 项目 } })).ownerId).toBe(乙.id);
    await 没归零(40);
  });
});

describe("1214A 冷项目：负责人停用时直属上级的行", () => {
  it("第 21 天乙已停用：直属上级只收一行「已停用，请安排跟进」（代收），不再多收一行抄送", async () => {
    await prisma.user.update({ where: { id: 乙.id }, data: { active: false } });
    invalidateSettingsCache();
    const m = await 冷项目分档(await 读组织(), await 生效组织规则(), 时(21), 1);
    expect(m.get(销管.id)?.代收.length).toBe(1);
    expect(m.get(销管.id)?.上级.length).toBe(0);
    expect(m.get(销管.id)?.负责.length).toBe(0);
    expect(m.get(乙.id)).toBeUndefined();
  });
});
