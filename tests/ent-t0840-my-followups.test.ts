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
    // 查数这条路在本人句后面还补复盘页的数（查表不补）
    expect(t.slice(t.indexOf(只算本人句) + 只算本人句.length)).toMatch(_n === "查数" ? /^\n\n复盘页「沟通」的算法不同[^\n]*$/ : /^$/);
    expect(t).toContain(只算本人句);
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
  for (const q of [问句, "把我的跟进记录按沟通内容分组", "按照标题归类跟进", "跟进内容分类统计一下", "能不能按内容分组", "不要按类型分，按内容分"]) expect.soft(问按内容分组(q), q).toBe(true);
  for (const q of ["按类型分组统计跟进", "跟进内容里提到预算的有几条", "按内容包含报价的统计", "不要按内容分组，按类型分", "别按内容分", "别把我的跟进按内容分组", "不用按沟通内容分类", undefined]) expect.soft(问按内容分组(q), String(q)).toBe(false);
});

describe("问句表：宁可不收，不可误收", () => {
  it.each([
    "我的跟进有多少", "我写的跟进有几条", "我自己记的沟通有多少条", "我上周的跟进", "我上周跟进了几次", "我上个月写的沟通有几条", "我最近7天的跟进有多少条",
    "俺的跟进有多少", "俺这个月记了几条跟进", "本人的跟进有多少条", "我本人这周的沟通", "我的跟近有多少", "我的勾通记录有几条", "我滴跟进一共几条",
    "帮我看看我今天记的跟进", "我的本月跟进有多少", "我的电话沟通按月份分组", "我的跟进里提到报价的有几条", "我的跟进不要按内容分组，按类型分", "麻烦统计一下我今年的沟通次数",
  ])("收：%s", (q) => expect(问的是我的跟进(q)).toBe(true));
  it.each([
    "我这个客户的跟进有多少条", "我这几个客户的沟通", "我这个项目的沟通有几条", "我这组的跟进有多少", "我这边的跟进", "我这条线的跟进", "我上级的跟进有多少",
    "除了我的跟进，其他人的有多少", "除了我的，其他人的跟进", "不是我的跟进有多少", "别算我的跟进", "我的跟进和张三的跟进各有多少", "我的和张三的跟进各多少", "我的跟进，张三呢",
    "我的跟进比老王多多少", "全部的和我的跟进各多少", "我的跟进和全部跟进各多少", "我们上周的跟进", "俺们的跟进有多少", "我团队的跟进", "我下属的跟进", "我部门上周的沟通",
    "我最近的几个客户的沟通", "我的跟进按记录人分", "张三本人的跟进", "和我的沟通有几次", "我上周组里的跟近",
  ])("不收：%s", (q) => expect(问的是我的跟进(q)).toBe(false));
});

describe("不收时照看得到的全部算，末尾写明算的是谁的", () => {
  const 人条 = (运算: string, 值: string) => ({ 条件: [{ 字段: "记录人", 运算, 值 }] });
  it("按人分组的不收：查数、查表两个人都在", async () => {
    expect.soft(总(await 查数("我的跟进有多少", { groupBy: "sales" }))).toBe(5);
    expect.soft((await 查表("我的跟进有多少", { 分组: "记录人" })).总数).toBe(5);
  });
  it("条件是「不等于」本人、指定了别人的，照条件算", async () => {
    for (const d of [await 查表("我的跟进有多少", 人条("不等于", "编造甲")), await 查表("我的跟进有多少", 人条("等于", "编造乙"))]) {
      expect.soft(d.总数).toBe(3); expect.soft(d.算的是谁).toContain("查询条件里写的记录人");
    }
    const 本人 = await 查表("我的跟进有多少", 人条("等于", "编造甲"));
    expect.soft(本人.总数).toBe(2); expect.soft(本人.算的是谁).toContain("只算您本人");
  });
  it("回答末尾：全部、指定记录人各一句；「帮我统计跟进」没说自己的不加", async () => {
    expect.soft(await 问("我这组的跟进有多少", [数类型], "电话 5 次。")).toBe("电话 5 次。\n\n以上算的是您看得到的全部沟通，不只您本人记的。");
    expect.soft(await 问("除了我的，其他人的跟进有多少", [{ name: "query_records", args: { ...表类型.args, ...人条("不等于", "编造甲") } }], "电话 3 次。")).toBe("电话 3 次。\n\n以上按查询条件里写的记录人算，不是只算您本人记的。");
    expect.soft(await 问("帮我统计跟进", [数类型], "电话 5 次。")).toBe("电话 5 次。");
  });
});
