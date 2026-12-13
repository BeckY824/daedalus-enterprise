/**
 * 1214A-cold 返工：沉睡客户的项目照发照出（E-989）、换负责人 / 公海领取按客户钟同一套归零、按项目动静日认三选一轮次、可改 1 / 2 / 3 / 4 / 5 / 8。
 * 时间全部由注入的固定时钟推出（固定基准日 + 相对天数），不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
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
import { 冷项目新口径开关 } from "@/lib/enterprise/cold-days";
import { 冷项目分档, 冷项目行文字, 首坎漏补 } from "@/lib/enterprise/cold-project-remind";
import { 读三选一卡, 本轮三选一 } from "@/lib/enterprise/cold-choice";
import { 读冷项目列表 } from "@/lib/enterprise/cold-choice-list";
import { 汇总文字 } from "@/lib/enterprise/tri-state-notice";
import { 生效组织规则 } from "@/lib/project/org-rules-store";

const 基 = 加天(beijingDay(new Date(0)), 40000);
const 日 = (n: number) => 加天(基, n);
const 时 = (n: number, hm = "10:00") => new Date(`${日(n)}T${hm}:00+08:00`);
// 客户那套故意写得很长：本文件只看项目自己的节奏，不让客户同日进公海挡住
const 套 = { 沉睡: 90, 待回收: 200, 进公海: 20 };
const 规则: 组织规则 = { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 基 }, 三态: { ...默认三态规则, 开: true, 内贸: 套, 外贸: 套 } };

let 乙: string, 甲: string, 客户: string, 项目: string, 还原: (() => void) | null;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(时(0));
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = (await prisma.user.create({ data: { email: "b", name: "乙", title: "", role: "SALES", password: "x" } })).id;
  甲 = (await prisma.user.create({ data: { email: "a", name: "甲", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales", line: "内贸", managerId: 甲 } });
  await prisma.entMember.create({ data: { userId: 甲, bizRole: "sales_mgr", line: "内贸" } });
  客户 = (await prisma.customer.create({ data: { name: "测试客户", phone: "13800000001", salesOwnerId: 乙, createdAt: 时(-10) } })).id;
  项目 = (await prisma.project.create({ data: { name: "线索", customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: 时(0) } })).id;
  await prisma.entCustomerClock.create({ data: { customerId: 客户, state: "沉睡", enteredDay: 日(-1) } });
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", 规则);
  invalidateSettingsCache();
  还原 = 注入开关读取((k) => ((k as string) === 冷项目新口径开关 ? true : undefined));
});
afterEach(() => { 还原?.(); 还原 = null; vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllEnvs(); });

const 收 = async (n: number, 间隔 = 1) => (await 冷项目分档(await 读组织(), await 生效组织规则(), 时(n), 间隔));

describe("沉睡客户名下的项目照发照出（E-989 更正）", () => {
  it("第 21 天：客户钟沉睡，负责人和直属上级照收项目即将停滞", async () => {
    const m = await 收(21);
    expect(m.get(乙)?.负责.length).toBe(1);
    expect(m.get(甲)?.上级.length).toBe(1);
  });
  it("第 43 天：沉睡客户的项目出三选一卡、出列表行、汇总出等你选", async () => {
    expect(await 读三选一卡(项目, 乙, 时(43))).not.toBeNull();
    expect((await 读冷项目列表({ id: 乙, role: "SALES" }, 时(43)))[0]).toMatchObject({ 天: 43, 到三选一: true });
    expect((await 收(43)).get(乙)?.待选?.length).toBe(1);
  });
  it("已进公海 / 已删的客户仍不出", async () => {
    await prisma.customer.update({ where: { id: 客户 }, data: { deletedAt: 时(1) } });
    expect(await 读三选一卡(项目, 乙, 时(43))).toBeNull();
    expect((await 收(21)).get(乙)).toBeUndefined();
  });
  it("客户同一天进公海（43 天）：项目跟着走，不出三选一（沉睡客户也一样）", async () => {
    const 短 = { 沉睡: 21, 待回收: 42, 进公海: 1 };
    await setSetting("orgRules", { ...规则, 三态: { ...规则.三态, 内贸: 短, 外贸: 短 } });
    invalidateSettingsCache();
    expect(await 读三选一卡(项目, 乙, 时(43))).toBeNull();
    expect((await 读冷项目列表({ id: 乙, role: "SALES" }, 时(43)))[0].节点).toContain("同日进公海");
    expect((await 收(43)).get(乙)?.待选 ?? []).toEqual([]);
  });
});

describe("换负责人 / 公海领取重新数（和客户钟同一套）", () => {
  const 痕 = (kind: "transfer" | "pool-claim", n: number) => prisma.projectNodeLog.create({ data: { projectId: 项目, userId: 甲, kind, fromOwnerId: 甲, toOwnerId: 乙, at: 时(n), fromPhase: "线索", fromNode: "", toPhase: "线索", toNode: "" } });
  it("公海领取当天归零：第 40 天领走，第 60 天才 20 天、第 61 天 21 天", async () => {
    await 痕("pool-claim", 40);
    expect((await 读冷项目们([项目], 时(60)))[项目]).toBeUndefined();
    expect((await 读冷项目们([项目], 时(61)))[项目]).toMatchObject({ 天: 21, 动静日: 日(40) });
    expect(await 读三选一卡(项目, 乙, 时(46))).toBeNull();
  });
  it("单个项目转让（客户那边没记录、第 1 次）归零", async () => {
    await 痕("transfer", 30);
    expect((await 读冷项目们([项目], 时(50)))[项目]).toBeUndefined();
    expect((await 读冷项目们([项目], 时(51)))[项目]?.天).toBe(21);
  });
  it("客户那边同日记了不归零的转让（clockReset = false）：项目不归零", async () => {
    await prisma.customerOwnerLog.create({ data: { customerId: 客户, at: 时(30), kind: "assign", fromOwnerId: 甲, toOwnerId: 乙, clockReset: false } as never });
    await 痕("transfer", 30);
    expect((await 读冷项目们([项目], 时(50)))[项目]).toMatchObject({ 天: 50, 动静日: 日(0) });
  });
});

describe("按项目自己的动静日认轮次（暂缓 / 改起点不挪）", () => {
  it("轮次标记 = 动静日：旧标记（按没动静天数推的）不再认，动静日对得上才认", async () => {
    const 档 = { 三选一: 43 };
    const 轮 = { coldDay: 日(0), deferCount: 1, deferNext: 73 };
    expect(本轮三选一(档, 轮, 48, 时(48), 日(0))).toEqual({ n: 1, 起: 73 });
    // 今天 − 天 = 暂缓后挪到别的日子，老算法认不出这一轮（次数被清）
    expect(本轮三选一(档, 轮, 43, 时(48), 日(0)).n).toBe(1);
    expect(本轮三选一(档, 轮, 43, 时(48)).n).toBe(0);
    expect(本轮三选一(档, 轮, 48, 时(48), 日(3))).toEqual({ n: 0, 起: 43 });
  });
});

describe("可改项", () => {
  it("1：停机跨过第 42 / 43 天（不到 7 天）补最近一次，每个项目一行", async () => {
    expect(首坎漏补(45, 42, 4)).toBe(true);
    expect(首坎漏补(45, 42, 3)).toBe(false); // 第 42 天扫过了
    expect(首坎漏补(45, 42, 9999)).toBe(false); // 水位很旧 / 刚打开：不连补
    const m = await 收(45, 4);
    expect(m.get(乙)?.待选?.length).toBe(1);
    expect(m.get(甲)?.上级.reduce((a, x) => a + x.数, 0)).toBe(1);
  });
  it("2：负责人已停用，直属上级那一行写已停用请安排跟进", async () => {
    await prisma.entMember.delete({ where: { userId: 乙 } });
    await prisma.user.update({ where: { id: 乙 }, data: { active: false } });
    const m = await 收(21);
    expect(m.get(甲)?.代收.length).toBe(1);
    expect(m.get(甲)?.上级.length).toBe(0);
  });
  it("3：到了三选一档，在职负责人只收等你选，不再收普通行（第 49 天）", async () => {
    const m = await 收(49);
    expect(m.get(乙)?.负责.length ?? 0).toBe(0);
    expect(m.get(乙)?.待选?.length).toBe(0);
    const n = await 收(43);
    expect(n.get(乙)?.负责.length ?? 0).toBe(0);
    expect(n.get(乙)?.待选?.length).toBe(1);
  });
  it("4：总管理那行写抄送你、标题写出项目停滞；5：第 42 天前后分两行", async () => {
    const 行 = { 客户名: "客", 负责人: 乙, 数: 1, 天: 42, 序: "p" };
    expect(冷项目行文字(行, "总管", () => "乙", { 停滞起: 42 })).toContain("项目停滞，抄送你");
    expect(冷项目行文字(行, "总管", () => "乙", { 停滞起: 42 })).not.toContain("裁决");
    const { title } = 汇总文字([], () => "乙", 甲, { 收: { 负责: [], 代收: [], 上级: [{ ...行, 天: 21 }], 总管: [行] }, 天数: { 标冷: 21, 抄上级: 21, 推总管理: 42 }, 新口径: true });
    expect(title).toContain("项目即将停滞（抄送你）");
    expect(title).toContain("项目停滞（抄送你）");
    // 5：同一客户两个项目，一个 21 天、一个 42 天，分成两行
    await prisma.project.create({ data: { name: "老线索", customerId: 客户, ownerId: 乙, creatorId: 乙, createdAt: 时(-21) } });
    const m = await 收(21 + 0);
    const 上 = m.get(甲)?.上级 ?? [];
    expect(上.length).toBe(2);
    expect(上.map((x) => x.天).sort()).toEqual([21, 42]);
  });
  it("8：列表节点写项目即将停滞 / 项目停滞", async () => {
    expect((await 读冷项目列表({ id: 乙, role: "SALES" }, 时(25)))[0].节点).toBe("项目即将停滞");
    expect((await 读冷项目列表({ id: 乙, role: "SALES" }, 时(42)))[0].节点).toBe("项目停滞");
  });
});
