/** 计划日期一律照留，原话里核不到出处就在卡上注「请核对时间」；日期对照带上周（T-1245）。从出卡入口走到工具，模型是桩；素材编造，时钟注入固定毫秒 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import dayjs from "dayjs";

const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[], 收到: "" }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async (m: unknown) => {
    model.收到 = JSON.stringify(m);
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: "c", function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (m: unknown) => ((model.收到 = JSON.stringify(m)), "好的。"),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 日期对照 } from "@/lib/agent/run";
import { SCHEMAS } from "@/lib/agent/schemas";
import { resetDb } from "./reset";

// 2008-03-12 周三（北京中午）
const 现在 = dayjs(Date.UTC(2008, 2, 12, 4));
const 我 = "t1245_me";
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const 填的 = "2008-03-19 10:00", 日子 = "2008-03-19T02:00:00.000Z";
let 客 = "";

beforeAll(async () => {
  await resetDb();
  await setSetting("business", { projectMode: true });
  await prisma.user.create({ data: { id: 我, name: "编造员工", email: `${我}@example.invalid`, role: "SALES", title: "", password: "x" } });
  await prisma.entMember.create({ data: { userId: 我, bizRole: "sales", line: "外贸" } });
  客 = (await prisma.customer.create({ data: { name: "编造甲", phone: "", createdAt: 现在.toDate(), bizLine: "外贸", salesOwnerId: 我 } })).id;
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在.toDate() });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  invalidateSettingsCache(); 忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });
afterAll(() => prisma.$disconnect());

/** 网页入口，走真的 propose_plan；前问 = 前几轮员工的问句。回 [卡上时间, 卡上那句理由] */
const 出卡 = async (原话: string, 依据?: string, 前问: string[] = [], plannedAt: string = 填的) => {
  model.calls = [{ name: "propose_plan", args: { id: 客, subject: "回访", plannedAt, method: "微信沟通", reason: "聊天", ...(依据 === undefined ? {} : { 日期依据: 依据 }) } }];
  const { runAgent } = await import("@/lib/agent/run");
  const r = await 以谁的身份(我, () => runAgent({ question: 原话, 原话, history: 前问.map((q) => ({ q, a: "好的，约周五。" })), user: { id: 我, name: "编造员工" }, b } as never, {} as never));
  expect(r.proposals).toHaveLength(1);
  const p = r.proposals[0] as { plannedAt?: string; reason?: string };
  return [p.plannedAt ?? "", p.reason];
};

describe("计划日期照留，核不到出处才请人核对", () => {
  it("日期依据是可选参数", () => {
    const s = SCHEMAS.propose_plan as { properties: Record<string, unknown>; required: string[] };
    expect(Object.keys(s.properties)).toContain("日期依据");
    expect(s.required).not.toContain("日期依据");
  });
  it("「下周三回访」，依据填「下周三」：照留，不加注", async () => {
    expect(await 出卡("下周三回访", "下周三")).toEqual([日子, "聊天"]);
  });
  it("「合同到期前两天提醒我」：照留，不清空", async () => {
    expect(await 出卡("合同到期前两天提醒我", "到期前两天")).toEqual([日子, "聊天"]);
  });
  it("「这个礼拜给他回电话」没填依据：照留，请核对时间", async () => {
    expect(await 出卡("这个礼拜给他回电话")).toEqual([日子, "请核对时间。聊天"]);
  });
  it("「周一寄了样品，记个跟进计划」模型自己编了日子：照留，请核对时间", async () => {
    expect(await 出卡("周一寄了样品，记个跟进计划", "下周三")).toEqual([日子, "请核对时间。聊天"]);
  });
  it("一个日子都没提、模型也没给：时间空，不加注", async () => {
    expect(await 出卡("给编造甲排个回访计划", undefined, [], "")).toEqual(["", "聊天"]);
  });
  it("依据是上一轮问句里说的：照留，不加注；只在 X³ 回答里出现的不算", async () => {
    expect(await 出卡("那就记个计划", "下周三", ["和客户约了下周三"])).toEqual([日子, "聊天"]);
    expect(await 出卡("那就记个计划", "周五", ["和客户聊过了"])).toEqual([日子, "请核对时间。聊天"]);
  });
});

it("日期对照带上周，过去的日子标「已过」", () => {
  const t = 日期对照(现在);
  expect(t).toContain("「上周几」");
  expect(t).toContain("上周 周一 03-03（已过）");
  expect(t).toContain("周三 03-05（已过）");
});
