/**
 * X³ 报的跟进次数和复盘页「沟通」对不上（本人记的 ≠ 我负责的项目上的全部沟通）：
 * 回答写明范围，末尾由程序补复盘页同一套函数（复盘沟通of）算的数；说了只算本人就不再补「看得到的全部」。
 * 名字是编的，时刻是注入的。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[], answer: "" }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: "c", function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (_m: unknown, _o: unknown, token: (t: string) => void) => { token(model.answer); return model.answer; },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { beijingDay } from "@/lib/business-clock";
import { 复盘沟通of } from "@/packs/board/lib/review-tabs-db";
import { 沟通有效数 } from "@/packs/board/lib/review-tabs";
import { dayjs } from "@/lib/utils";
import { resetDb } from "./reset";

/** 注入的时刻：某月 15 日中午（北京），本月前后都有余地 */
const 现在 = new Date(1_700_013_600_000);
const 月初 = dayjs(现在).startOf("month");
const 我 = "x3fb_me", 他 = "x3fb_other";
const b = { ...DEFAULT_BUSINESS, projectMode: true };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("business", { projectMode: true });
  for (const id of [我, 他]) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@example.invalid`, role: "SALES", title: "", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales", line: "外贸" } });
  }
  const 客 = (await prisma.customer.create({ data: { name: "编造客户", phone: "", createdAt: 月初.toDate(), bizLine: "外贸", salesOwnerId: 我 } })).id;
  const 项目 = (await prisma.project.create({ data: { name: "编造项目", customerId: 客, ownerId: 我, creatorId: 我, createdAt: 月初.toDate() } })).id;
  const 记 = async (ownerId: string, i: number, 多: { 无效?: boolean; 删?: boolean; 不挂?: boolean } = {}) => {
    const f = await prisma.followUp.create({ data: { type: i % 2 ? "PHONE" : "OTHER", title: "", content: `编造沟通第${i}条，聊了报价和交期`, customerId: 客, ownerId, occurredAt: new Date(现在.getTime() - i * 3600_000), createdAt: 现在, ...(多.删 ? { deletedAt: 现在 } : {}) } });
    if (!多.不挂) await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: 项目, node: "潜客培育" } });
    if (多.无效) await prisma.entFollowUpInvalid.create({ data: { followUpId: f.id, reason: "编造" } });
  };
  // 本人记 3 条有效 + 1 条无效；同事记在我项目上 2 条；删掉的 1 条两边都不算
  await 记(我, 1); await 记(我, 2); await 记(我, 3); await 记(我, 4, { 无效: true });
  await 记(他, 5); await 记(他, 6); await 记(他, 7, { 删: true });
  invalidateSettingsCache(); 忘掉企业版范围();
  model.calls = []; model.answer = "模型自己的话。";
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 问 = async (question: string, calls: typeof model.calls) => {
  model.calls = [...calls];
  const { runAgent } = await import("@/lib/agent/run");
  let 屏 = "";
  const r = await 以谁的身份(我, () => runAgent({ question, 原话: question, user: { id: 我, name: `名${我}` }, b } as never, { onToken: (t: string) => { 屏 += t; }, onReset: () => { 屏 = ""; } } as never));
  expect(屏).toBe(r.text);
  return r.text;
};
const 段 = { from: beijingDay(月初.toDate()), to: beijingDay(现在) };
const 复盘页数 = () => 以谁的身份(我, async () => 沟通有效数(await 复盘沟通of([我], { 段: "custom", 区间: 段 })));
const 查数 = { name: "query_metric", args: { metric: "followups_count", from: 段.from, to: 段.to } };
const 回顾 = { name: "my_recap", args: { period: "this_month" } };

describe.each([
  ["查数", [查数]],
  ["回顾", [回顾]],
  ["回顾 + 查数", [回顾, 查数]],
])("本月跟进几次：%s", (_名, calls) => {
  it("写明只算本人，末尾给复盘页同一个数，不说看得到的全部", async () => {
    const 数 = await 复盘页数();
    expect(数).toMatchObject({ 有效: 5, 无效: 1 });
    const text = await 问("我本月跟进了几次客户？", calls);
    expect.soft(text).toContain("只算您本人记的沟通");
    expect.soft(text).not.toContain("看得到的全部");
    expect.soft(text).toContain(`有效 ${数.有效} · 无效 ${数.无效}`);
    expect.soft(text).toContain("复盘");
  });
});

it("没问自己的：不补复盘页数", async () => {
  expect(await 问("按类型统计跟进", [{ name: "query_metric", args: { metric: "followups_count", groupBy: "type" } }])).not.toContain("复盘");
});
