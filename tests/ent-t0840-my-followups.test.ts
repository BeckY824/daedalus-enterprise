/**
 * T-0840：X³ 问「按内容分组统计我的跟进」。换了分组口径由程序在开头明说；说「我的」只算本人记的，并写清算的是谁的。
 * 查表（query_records）和查数（query_metric）两条都看；流式推出去的字和返回的 text 必须一样。名字、文字全是编的。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const model = vi.hoisted(() => ({ calls: [] as { name: string; args: unknown }[], answer: "", n: 0 }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "只基于数据回答",
  chatMessagesJSON: async () => ({ final: true }),
  chatTools: async () => {
    model.n += 1;
    const next = model.calls.shift();
    return { text: "", toolCalls: next ? [{ id: `c${model.n}`, function: { name: next.name, arguments: JSON.stringify(next.args) } }] : [] };
  },
  chatTextStream: async (_m: unknown, _o: unknown, token: (t: string) => void) => { for (const ch of model.answer) token(ch); return model.answer; },
}));

import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOLS } from "@/lib/agent/tools";
import { 认意图 } from "@/lib/agent/intents";
import { 问的是我的跟进, 问按内容分组, 只算本人句 } from "@/lib/agent/follow-mine";
import { resetDb } from "./reset";

const 现在 = new Date(1_700_013_600_000);
const 我 = "t0840_me", 他 = "t0840_other";
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const 问句 = "按内容分组统计我的跟进";

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache(); 忘掉企业版范围();
  model.calls = []; model.n = 0;
  for (const [id, name] of [[我, "编造甲"], [他, "编造乙"]] as const) {
    await prisma.user.create({ data: { id, email: `${id}@example.invalid`, name, password: "x", role: "ADMIN" } });
    await prisma.entMember.create({ data: { userId: id, bizRole: "director" } });
  }
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "", salesOwnerId: 我 } });
  const 记 = (ownerId: string, i: number) => prisma.followUp.create({ data: { type: "PHONE", title: "", content: `编造沟通内容第${i}条，聊了报价和交期`, customerId: c.id, ownerId, occurredAt: new Date(现在.getTime() - i * 3600_000), createdAt: 现在 } });
  await 记(我, 1); await 记(我, 2); for (const i of [3, 4, 5]) await 记(他, i);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 工具 = async (名: string, 参: object, 问题?: string) =>
  (await 以谁的身份(我, () => TOOLS.find((t) => t.name === 名)!.run(参 as never, { userId: 我, userName: "编造甲", 问题, b, recordOffset: 0, proposals: [] }))).data as Record<string, unknown>;
const 查数 = (问题?: string, 多: object = {}) => 工具("query_metric", { metric: "followups_count", groupBy: "type", ...多 }, 问题);
const 查表 = (问题?: string, 多: object = {}) => 工具("query_records", { 表: "跟进记录", 分组: "类型", ...多 }, 问题);
const 总 = (d: Record<string, unknown>) => (d.rows as { value: number }[]).reduce((a, r) => a + r.value, 0);

async function 问(question: string, calls: typeof model.calls, answer: string) {
  model.calls = [...calls]; model.answer = answer;
  let 屏 = "";
  const { runAgent } = await import("@/lib/agent/run");
  const r = await 以谁的身份(我, () => runAgent({ question, 原话: question, user: { id: 我, name: "编造甲" }, b }, { onToken: (t) => { 屏 += t; }, onReset: () => { 屏 = ""; } }));
  expect(屏).toBe(r.text);
  return r.text;
}
const 数类型 = { name: "query_metric", args: { metric: "followups_count", groupBy: "type" } };
const 表类型 = { name: "query_records", args: { 表: "跟进记录", 分组: "类型" } };

describe("说「我的」只算本人", () => {
  it("查数、查表都只数本人记的，结果里写清算的是谁的", async () => {
    const 数 = await 查数(问句), 表 = await 查表(问句);
    expect.soft(总(数)).toBe(2); expect.soft(表.总数).toBe(2);
    for (const d of [数, 表]) expect.soft(d.算的是谁).toContain("只算您本人");
    expect.soft((await 查表(问句, { 分组: undefined, 只计数: true })).总数).toBe(2);
  });
  it("没说「我的」：照旧是看得到的全部，也写清；点名查别人的不改", async () => {
    const 数 = await 查数("按类型统计跟进"), 表 = await 查表();
    expect.soft(总(数)).toBe(5); expect.soft(表.总数).toBe(5);
    for (const d of [数, 表]) expect.soft(d.算的是谁).toContain("看得到的全部");
    const 别人 = await 查表("我的跟进和编造乙的跟进各多少", { 条件: [{ 字段: "记录人", 运算: "等于", 值: "编造乙" }] });
    expect.soft(别人.总数).toBe(3); expect.soft(String(别人.算的是谁)).not.toContain("只算您本人");
  });
});

describe("答案里由程序说清", () => {
  it.each([["查数", 数类型], ["查表", 表类型]])("%s：开头先说不能按内容分、现在按类型分，末尾说只算本人", async (_n, 调) => {
    const t = await 问(问句, [调], "电话 2 次。");
    expect(t).toMatch(/^沟通内容每条都不一样，不能按内容分组；下面是按「[^」]*类型」分的。\n\n电话 2 次。/);
    expect(t.endsWith(只算本人句)).toBe(true);
  });
  it("按类型问的不说不能按内容分；没说「我的」不说只算本人；模型说过只算本人的不重复", async () => {
    expect.soft(await 问("按类型分组统计我的跟进", [表类型], "电话 2 次。")).toBe(`电话 2 次。\n\n${只算本人句}`);
    expect.soft(await 问("按类型分组统计跟进", [表类型], "电话 5 次。")).toBe("电话 5 次。");
    expect.soft(await 问("按类型分组统计我的跟进", [表类型], "电话 2 次，只算您本人记的。")).toBe("电话 2 次，只算您本人记的。");
  });
  it("本人一条都没有：说没找到，也说清只看了本人的", async () => {
    await prisma.followUp.deleteMany({ where: { ownerId: 我 } });
    expect(await 问(问句, [表类型], "没有。")).toContain(只算本人句);
  });
});

it("直连不接这句，都走上面两个工具", () => {
  for (const q of [问句, "我的跟进按内容分组", "按类型分组统计我的跟进"]) expect.soft(认意图(q), q).toBeNull();
});
it("认「我的跟进」：只认本人的，客户、项目、团队的不认", () => {
  for (const q of [问句, "我的跟进记录按沟通内容分组", "我这周记的沟通有多少条", "帮我统计我自己的跟进", "我本月跟进了多少次", "我最近的电话沟通有几条", "我记了多少条沟通"]) expect.soft(问的是我的跟进(q), q).toBe(true);
  for (const q of ["帮我统计跟进", "我们的跟进有多少", "我的客户的跟进有多少", "我负责的项目的沟通", "我部门的跟进", "给我看张三的跟进", "我想看李四的沟通", "我跟进的客户有多少", "我的跟进在团队里排第几", "我的跟进计划", undefined]) expect.soft(问的是我的跟进(q), String(q)).toBe(false);
});
it("认「按内容分组」", () => {
  for (const q of [问句, "把我的跟进记录按沟通内容分组", "按照标题归类跟进", "跟进内容分类统计一下"]) expect.soft(问按内容分组(q), q).toBe(true);
  for (const q of ["按类型分组统计跟进", "跟进内容里提到预算的有几条", "按内容包含报价的统计", undefined]) expect.soft(问按内容分组(q), String(q)).toBe(false);
});
