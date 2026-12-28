/**
 * T-1384 字数不够的沟通交 AI 按语义判（判定部分）：默认不送；只有 AI 明说认真才算；没看成不算、可重送。
 * 判官全是注入的假判官，不调真模型；不写日历日期。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "乙", email: "乙", role: "SALES", title: "", avatar: null as string | null },
  配置: null as { model: string } | null,
  发出: [] as { content: string }[][],
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/llm", async (原) => ({
  ...(await 原<object>()),
  getLlmConfig: async () => mocks.配置,
  chatMessagesJSON: async (msgs: { content: string }[]) => { mocks.发出.push(msgs); return { 认真: true }; },
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 二期起键, 整词起键, 首条起键, 无效沟通原因of, 可送AI复核, 挂词表属性, 抄词表 } from "@/lib/enterprise/tri-state-quota";
import { 读占位词 } from "@/lib/enterprise/tri-state-db";
import { 记无效标记 } from "@/lib/enterprise/meaningless-dup";
import { 提示词系统, 短句提示词系统 } from "@/lib/enterprise/ai-judge";
import { AI复核并重判, 设AI复核调度 } from "@/lib/enterprise/ai-judge-run";
import { 真判官 } from "@/lib/enterprise/ai-judge-llm";
import { beijingDay } from "@/lib/business-clock";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 等通知推完 } from "@/lib/enterprise/notify";

const 短句 = "去考察了";

describe("哪些短句能送", () => {
  it("开着：2 个中文字或 1 个英文词起送；1 个字、纯数字、纯表情不送；关着一律不送", () => {
    for (const x of [短句, "寄了样", "Visited"]) expect(可送AI复核("太短", x, true)).toBe(true);
    for (const x of ["嗯", "a", "12345", "👍👍👍", "！！", "1个"]) expect(可送AI复核("太短", x, true)).toBe(false);
    expect(可送AI复核("太短", 短句)).toBe(false);
    expect(可送AI复核("占位词", "已联系", true)).toBe(false);
    expect(可送AI复核("凑字", "哈哈哈哈")).toBe(true);
  });
  it("凑字类 AI 没看成照旧算有效；短句没看成不算", () => {
    const 词 = 挂词表属性(挂词表属性(抄词表(undefined), "二期起", new Date(0)), "首条", { 起: new Date(0), 字: 10, 词: 5 });
    expect(无效沟通原因of("哈".repeat(12), { 占位词: 词, 附件: { AI复核: "未复核" } })).toBeNull();
    expect(无效沟通原因of(短句, { 占位词: 词, 附件: { AI复核: "未复核" } })).toBe("太短");
    expect(无效沟通原因of(短句, { 占位词: 词, 附件: { AI复核: "无效" } })).toBe("太短");
    expect(无效沟通原因of(短句, { 占位词: 词, 重复上一条: true, 附件: { AI复核: "有效" } })).toBe("太短");
  });
  it("抄词表带得走开关", () => {
    expect(抄词表(挂词表属性(抄词表(undefined), "短句送AI", true)).短句送AI).toBe(true);
    expect(抄词表(undefined).短句送AI).toBeUndefined();
  });
  it("真判官按原因选提示词", async () => {
    mocks.发出.length = 0;
    await 真判官(短句, 100, "太短");
    await 真判官("好的收到", 100, "敷衍短句");
    expect(mocks.发出.map((m) => m[0].content)).toEqual([短句提示词系统, 提示词系统]);
  });
});

let 乙 = "", 客户 = "";
const 记 = (content: string) => saveFollowUp({ customerId: 客户, type: "PHONE", status: "已完成", content, occurredAt: `${beijingDay(new Date(86_400_000))} 00:00` }) as Promise<{ ok: boolean; id: string }>;
const 无效行 = (id: string) => prisma.entFollowUpInvalid.findUnique({ where: { followUpId: id } });
const 复核行 = (id: string) => prisma.entFollowAiJudge.findUnique({ where: { followUpId: id } });
const 开词表 = async () => 挂词表属性(抄词表(await 读占位词(prisma)), "短句送AI", true);
const 开 = { 短句送AI: true };

describe("短句存库", () => {
  const 排: string[] = [];
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    mocks.配置 = null;
    乙 = (await prisma.user.create({ data: { email: "乙", name: "乙", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 乙, bizRole: "sales", line: "内贸" } });
    mocks.user = { ...mocks.user, id: 乙 };
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙, contacts: { create: { name: "甲联系人", phone: "13800000001", isPrimary: true } } } })).id;
    await prisma.project.create({ data: { name: "项目", customerId: 客户, ownerId: 乙, creatorId: 乙, phase: "线索", node: "线索验证" } });
    await setSetting(规则.无意义沟通拦.key, false);
    await setSetting(二期起键, new Date(0).toISOString());
    await setSetting(整词起键, new Date(0).toISOString());
    await setSetting(首条起键, new Date(0).toISOString());
    invalidateSettingsCache();
    排.length = 0;
    设AI复核调度((id) => 排.push(id));
  });
  afterAll(async () => { 设AI复核调度(null); await 等通知推完(); await prisma.$disconnect(); });

  it("默认关：不请也不送，结果和原来一样", async () => {
    const r = await 记(短句);
    expect((await 无效行(r.id))?.reason).toBe("太短");
    expect(排).toEqual([]);
    const 判官 = vi.fn(async () => true);
    expect((await AI复核并重判(r.id, { 判官 })).结果).toBe("不用复核");
    expect(判官).not.toHaveBeenCalled();
    expect(await 复核行(r.id)).toBeNull();
  });

  it("开着：保存重判时请 AI；AI 说认真 → 算有效，原因传给判官", async () => {
    const r = await 记(短句);
    expect(await 记无效标记(prisma, r.id, await 开词表())).toBe("太短");
    expect(排).toEqual([r.id]);
    const 判官 = vi.fn<(正文: string, 超时: number, 原因?: string) => Promise<boolean>>(async () => true);
    expect((await AI复核并重判(r.id, { 判官, ...开 })).结论).toBe("认真");
    expect(判官.mock.calls[0][2]).toBe("太短");
    expect(await 无效行(r.id)).toBeNull();
    // 开关再关（默认词表重判）：已判算的不翻回
    expect(await 记无效标记(prisma, r.id)).toBeNull();
  });

  it("AI 说不认真、超时、报错 → 不算；没看成的记「暂不算」，刚看完不自己再请", async () => {
    const 判官们 = [async () => false, () => new Promise<boolean>(() => {}), async () => { throw new Error("断了"); }];
    for (const [i, 判官] of 判官们.entries()) {
      const r = await 记(`去考察了${"啊".repeat(i)}`);
      排.length = 0;
      await AI复核并重判(r.id, { 判官, 超时: 20, ...开 });
      expect((await 无效行(r.id))?.reason).toBe("太短");
      expect(排).toEqual([]);
      if (i) expect(await 复核行(r.id)).toMatchObject({ status: "未复核", note: "AI 未复核，暂不算" });
    }
  });

  it("没配 AI → 不算，不落结论", async () => {
    const r = await 记(短句);
    expect((await AI复核并重判(r.id, 开)).结果).toBe("AI没开");
    expect((await 无效行(r.id))?.reason).toBe("太短");
    expect(await 复核行(r.id)).toBeNull();
  });

  it("上次未复核，再存一次 → 重请、可重送；看过不认真的不再请", async () => {
    const r = await 记(短句);
    await AI复核并重判(r.id, { 判官: async () => null, ...开 });
    排.length = 0;
    await 记无效标记(prisma, r.id, await 开词表());
    expect(排).toEqual([r.id]);
    expect((await AI复核并重判(r.id, { 判官: async () => false, ...开 })).结论).toBe("不认真");
    排.length = 0;
    await 记无效标记(prisma, r.id, await 开词表());
    expect(排).toEqual([]);
    expect((await AI复核并重判(r.id, { 判官: async () => true, ...开 })).结果).toBe("已复核过");
  });

  it("改长到够字数 → 按规则直接算，旧结论作废", async () => {
    const r = await 记(短句);
    await AI复核并重判(r.id, { 判官: async () => false, ...开 });
    await prisma.followUp.update({ where: { id: r.id }, data: { content: "去客户现场考察了生产线和仓库" } });
    排.length = 0;
    expect(await 记无效标记(prisma, r.id, await 开词表())).toBeNull();
    expect(排).toEqual([]);
  });

  it("和上一条一字不差、按飞书原文判的、占位词与 1 个字等 → 不送不算", async () => {
    await 记(短句);
    const 重 = await 记(短句);
    const 判官 = vi.fn(async () => true);
    expect((await AI复核并重判(重.id, { 判官, ...开 })).结果).toBe("不用复核");
    for (const x of ["嗯", "12345", "👍👍👍", "已联系"]) {
      const r = await 记(x);
      排.length = 0;
      await 记无效标记(prisma, r.id, await 开词表());
      expect(排).toEqual([]);
      expect((await AI复核并重判(r.id, { 判官, ...开 })).结果).toBe("不用复核");
      expect(await 无效行(r.id)).not.toBeNull();
    }
    const 词 = 挂词表属性(抄词表(undefined), "首条", { 起: new Date(0), 字: 10, 词: 5 });
    expect(无效沟通原因of("纪要写得很长很长很长很长", { 占位词: 词, 附件: { 原文: 短句, AI复核: "有效" } })).toBe("太短");
    expect(判官).not.toHaveBeenCalled();
  });
});
