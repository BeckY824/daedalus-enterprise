/**
 * 8.1 转写计量：每 10 分钟 5 点（X-187），向上取整，转写成功后事后记账；只记账不拦、没授权不写账、同一轮转写只记一次。
 * 授权状态直接注入；用户 id 是编造的；时钟拨到真实今天 +400 天（不写年份字面量）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 余额, 对账, 入账, 冻结 } from "@/lib/enterprise/credit";
import { 转写点数, 清授权缓存, 点数配置键, 漏记统计, 清漏记统计 } from "@/lib/enterprise/credit-meter";
import { 记转写计量, 转写请求号 } from "@/lib/enterprise/recording/rec-jobs";
import { 改月上限 } from "@/lib/enterprise/credit-cap";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import type { 授权状态 } from "@/lib/license";

const 真今 = Date.now();
const 授权 = (点数月额: number | null, 只记账: boolean): 授权状态 => ({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额, 点数只记账: 只记账, 启用功能: ["*"], 签发时间: new Date().toISOString() } });
const 只记账 = 授权(null, true);
const 无授权: 授权状态 = { 状态: "缺失", 原因: "x" };
const 录 = { id: "rec1", authorId: "u1", asrTaskId: JSON.stringify([{ t: "task-1", 起: 0 }]), asrSubmittedAt: new Date(真今) };
const 分 = 60_000;

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(真今 + 400 * 86400e3);
  await resetDb();
  清授权缓存();
  清漏记统计();
  invalidateSettingsCache();
});
afterEach(async () => {
  vi.useRealTimers();
  expect(await 对账()).toMatchObject({ 成立: true });
});

describe("转写点数：每档 10 分钟、向上取整、至少一档", () => {
  it.each([
    [1_000, 5], [10 * 分, 5], [10 * 分 + 1, 10], [25 * 分, 15], [60 * 分, 30], [0, 5],
  ])("%i 毫秒 → %i 点", (ms, 点) => expect(转写点数(ms, 5)).toBe(点));
  it("基准改了跟着变；基准非法时至少 1 点一档", () => {
    expect(转写点数(25 * 分, 8)).toBe(24);
    expect(转写点数(分, 0)).toBe(1);
  });
});

describe("记转写计量", () => {
  it("只记账：25 分钟 = 3 档 15 点，已结算、ledgerOnly，余额 -15", async () => {
    await 记转写计量(录, 25 * 分, 只记账);
    expect(await prisma.entCreditHold.findFirstOrThrow({ where: { entry: "asr" } })).toMatchObject({ status: "已结算", ledgerOnly: true, points: 15 });
    expect(await 余额()).toBe(-15);
  });
  it("点数基准走配置", async () => {
    await setSetting(点数配置键, { asr: 8 });
    await 记转写计量(录, 11 * 分, 只记账);
    expect(await 余额()).toBe(-16);
  });
  it("同一轮转写重复进来只记一次；重新交过（提交时刻变了）是新的一笔", async () => {
    await 记转写计量(录, 5 * 分, 只记账);
    await 记转写计量({ ...录 }, 5 * 分, 只记账);
    expect(await prisma.entCreditHold.count({ where: { entry: "asr" } })).toBe(1);
    expect(await 余额()).toBe(-5);
    const 新 = { ...录, asrSubmittedAt: new Date(真今 + 1000) };
    expect(转写请求号(新)).not.toBe(转写请求号(录));
    await 记转写计量(新, 5 * 分, 只记账);
    expect(await 余额()).toBe(-10);
  });
  it("档位边界按毫秒原值：600000 毫秒 1 档 5 点，600001 毫秒 2 档 10 点（不先四舍五入成秒）", async () => {
    await 记转写计量(录, 10 * 分, 只记账);
    expect(await 余额()).toBe(-5);
    await 记转写计量({ ...录, id: "rec2" }, 10 * 分 + 1, 只记账);
    expect(await 余额()).toBe(-15);
  });
  it("请求号已收口（同一轮转写重复进来）：安静跳过，不打「记账出错」，也不算漏记", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await 记转写计量(录, 5 * 分, 只记账);
      await 记转写计量({ ...录 }, 5 * 分, 只记账);
      expect(warn.mock.calls.filter((c) => String(c[0]).includes("记账出错"))).toHaveLength(0);
      expect(漏记统计().次数).toBe(0);
      expect(await prisma.auditLog.count({ where: { action: "credit_leak" } })).toBe(0);
    } finally {
      warn.mockRestore();
    }
  });
  it("请求号冲突（同号但点数对不上）：不是重复，记一笔漏记（统计 +1、审计带请求号）", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await 冻结({ 入口: "asr", 用户: "u1", 点数: 99, 请求号: 转写请求号(录), 授权: 只记账.状态 === "有效" ? 只记账.授权 : undefined });
      await 记转写计量(录, 5 * 分, 只记账);
      expect(漏记统计().次数).toBe(1);
      expect(漏记统计().最近).toMatchObject({ 入口: "asr", 类型: "请求号冲突" });
      const 审计 = await prisma.auditLog.findMany({ where: { action: "credit_leak" } });
      expect(审计).toHaveLength(1);
      expect(JSON.parse(String(审计[0].detail))).toMatchObject({ 请求号: 转写请求号(录), 录音id: "rec1" });
    } finally {
      warn.mockRestore();
    }
  });
  it("没有授权（c2 现状）：不写账", async () => {
    await 记转写计量(录, 25 * 分, 无授权);
    expect(await prisma.entCreditHold.count()).toBe(0);
  });
  it("计量模式余额够：按档扣；不够：不抛、不记账（转写已做完，只 warn）", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await 入账({ 点数: 20, 来源: "调整" });
      await 记转写计量(录, 15 * 分, 授权(100, false)); // 2 档 10 点
      expect(await 余额()).toBe(10);
      await 记转写计量({ ...录, id: "rec2" }, 45 * 分, 授权(100, false)); // 5 档 25 点 > 10
      expect(await 余额()).toBe(10);
      expect(warn).toHaveBeenCalled();
      // 转写已做完、记不上：写一条 credit_leak 审计（entityId asr，带录音 id、需要、余额），漏记统计 +1
      expect(漏记统计().次数).toBe(1);
      expect(漏记统计().最近).toMatchObject({ 入口: "asr", 类型: "事后记账余额不足" });
      const 审计 = await prisma.auditLog.findMany({ where: { action: "credit_leak" } });
      expect(审计).toHaveLength(1);
      expect(审计[0]).toMatchObject({ entityId: "asr" });
      expect(JSON.parse(String(审计[0].detail))).toMatchObject({ 录音id: "rec2", 需要: 25, 余额: 10, 类型: "事后记账余额不足" });
    } finally {
      warn.mockRestore();
    }
  });
  it("转写做完才到月上限：已发生的消耗照扣，记 1 笔 credit_member_cap 审计，不漏记", async () => {
    vi.useRealTimers(); // 账本行的 createdAt 是库引擎写的真实时刻，月初按真实现在算
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      vi.setSystemTime(真今); // 月上限按「现在」所在的北京月算：时钟拨回真实现在
      await 入账({ 点数: 100, 来源: "调整" });
      await 改月上限({ 操作人: { id: "adm", name: "管" }, 成员: { id: "u1", name: "甲" }, 新值: 5 });
      await 记转写计量(录, 15 * 分, 授权(100, false)); // 10 点：此时已用 0 < 5，放行
      await 记转写计量({ ...录, id: "rec2" }, 5 * 分, 授权(100, false)); // 已用 10 ≥ 5：照扣 5 点，只记审计
      expect(await 余额()).toBe(85);
      expect(漏记统计().次数).toBe(0);
      const 审计 = await prisma.auditLog.findMany({ where: { action: "credit_member_cap" } });
      expect(审计).toHaveLength(1);
      expect(审计[0].summary).toContain("事后记账未拦");
    } finally {
      warn.mockRestore();
    }
  });

});
