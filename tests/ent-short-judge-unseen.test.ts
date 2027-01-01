/**
 * T-1384 补话：短沟通 AI 没看成（超时、出错）时，行数据多带 AI没看成。结论直接写表（不调模型）；时刻固定。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

// 标记这条路上每查一次结论表都走一次 分段查：数它就是数查询
const 数 = vi.hoisted(() => ({ 次: 0 }));
vi.mock("@/lib/sql-chunk", async (原) => {
  const m = await 原<typeof import("@/lib/sql-chunk")>();
  return { ...m, 分段查: ((...a: Parameters<typeof m.分段查>) => { 数.次++; return m.分段查(...a); }) as typeof m.分段查 };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 二期起键, 整词起键, 首条起键 } from "@/lib/enterprise/tri-state-quota";
import { 记无效标记 } from "@/lib/enterprise/meaningless-dup";
import { 落AI复核, 复核一条, type AI结论 } from "@/lib/enterprise/ai-judge";
import { 短句起键 } from "@/lib/enterprise/short-judge";
import { 规则 } from "@/lib/enterprise/rules";
import { 沟通标记们, 标记字段 } from "@/lib/enterprise/follow-marks";

const 长 = "和客户确认了下周到厂看生产线的时间安排";
const 时 = new Date(1_700_020_000_000);
let 乙 = "", 户 = "";

const 开关 = async (开: boolean) => { await setSetting(规则.短句AI看意思.key, 开); invalidateSettingsCache(); };
const 重判 = (id: string) => 记无效标记(prisma, id, undefined, { 不请复核: true });
async function 记(content: string, 结论?: AI结论, 原因 = "太短") {
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "电话", status: "已完成", content, customerId: 户, ownerId: 乙, createdAt: 时 } });
  if (结论) await 落AI复核(prisma, f.id, content, 结论, undefined, 原因);
  await 重判(f.id);
  return { id: f.id, content };
}
const 字段 = async (行: { id: string; content: string }) => 标记字段(await 沟通标记们([行]), 行.id);

describe("短沟通 AI 没看成", () => {
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
    户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙 } })).id;
    for (const k of [二期起键, 整词起键, 首条起键, 短句起键]) await setSetting(k, new Date(0).toISOString());
    await 开关(true);
  });
  afterAll(async () => { await prisma.$disconnect(); });

  it("开着、太短、AI 超时 → 未计入带 AI没看成", async () => {
    const 结论 = await 复核一条("去考察了", () => new Promise<never>(() => {}), 1, "太短");
    expect(结论).toBe("未复核");
    expect(await 字段(await 记("去考察了", 结论))).toEqual({ 未计入: "太短", AI没看成: true });
  });

  it("开着、太短、AI 说不认真 → 照旧的太短", async () => {
    expect(await 字段(await 记("去考察了", "不认真"))).toEqual({ 未计入: "太短" });
  });

  it("没看成后改写、字数够了 → 什么标都没有", async () => {
    const 行 = await 记("去考察了", "未复核");
    await prisma.followUp.update({ where: { id: 行.id }, data: { content: 长 } });
    await 重判(行.id);
    expect(await 字段({ id: 行.id, content: 长 })).toEqual({});
  });

  it("没看成后改写、仍不够 → 旧结论不算数；重新送又没看成才带", async () => {
    const 行 = await 记("去考察了", "未复核");
    const 新 = { id: 行.id, content: "去拜访了" };
    await prisma.followUp.update({ where: { id: 行.id }, data: { content: 新.content } });
    await 重判(行.id);
    expect(await 字段(新)).toEqual({ 未计入: "太短" });
    await 落AI复核(prisma, 行.id, 新.content, "未复核", undefined, "太短");
    await 重判(行.id);
    expect(await 字段(新)).toEqual({ 未计入: "太短", AI没看成: true });
  });

  it("开着：多行只多一次结论表查询", async () => {
    const 行们 = [await 记("去考察了", "未复核"), await 记("去拜访了", "未复核")];
    数.次 = 0;
    await 沟通标记们(行们);
    expect(数.次).toBe(2);
  });

  it("开关关着 → 不带、不多查", async () => {
    const 行 = await 记("去考察了", "未复核");
    await 开关(false);
    数.次 = 0;
    expect(await 字段(行)).toEqual({ 未计入: "太短" });
    expect(数.次).toBe(1);
  });

  it("另几种无效原因没看成 → 照旧按有效，不带", async () => {
    const 行 = await 记("测试测试测试测试测试测试", "未复核", "整词重复");
    expect(await 字段(行)).toEqual({});
  });
});
