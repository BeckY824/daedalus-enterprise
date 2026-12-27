/**
 * T-1232：X³ 查找类答错。模型用剧本假扮，素材全编造，时钟固定注入。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

const model = vi.hoisted(() => ({ 决策: [] as ({ name: string; args: string } | null)[], 决策次数: 0, 回答: [] as string[], 收到: [] as string[] }));
vi.mock("@/lib/llm", () => ({
  buildSystemPrompt: () => "系统提示",
  chatMessagesJSON: async () => ({ final: true }),
  chatTextStream: async (_m: unknown, _o: unknown, onToken: (t: string) => void) => {
    const t = model.回答.shift() ?? "模型的话";
    onToken(t);
    return t;
  },
  chatTools: async (messages: { content: unknown }[]) => {
    model.决策次数 += 1;
    model.收到.push(messages.map((m) => String(m.content ?? "")).join("\n"));
    const 这轮 = model.决策.shift() ?? null;
    return { text: "", toolCalls: 这轮 ? [{ id: `c${model.决策次数}`, function: { name: 这轮.name, arguments: 这轮.args } }] : [] };
  },
}));

import { prisma } from "@/lib/prisma";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOL_MAP } from "@/lib/agent/tools";
import type { ToolContext } from "@/lib/agent/tool-context";
import { 认意图 } from "@/lib/agent/intents";
import { runAgent } from "@/lib/agent/run";
import { resetDb } from "./reset";
import { FOLLOW_STATUSES } from "@/lib/constants";

const 现在 = new Date(1_700_013_600_000);
const 我 = "t1232_me", 他 = "t1232_other", 空 = "t1232_zero";
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const 建客户 = (name: string, salesOwnerId: string, 多: object = {}) => prisma.customer.create({ data: { name, phone: "", createdAt: 现在, bizLine: "外贸", salesOwnerId, ...多 } });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("business", { projectMode: true });
  for (const id of [我, 他, 空]) {
    await prisma.user.create({ data: { id, name: `名${id}`, email: `${id}@example.invalid`, role: "SALES", title: "", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole: "sales", line: "外贸" } });
  }
  invalidateSettingsCache(); 忘掉企业版范围();
  Object.assign(model, { 决策: [], 决策次数: 0, 回答: [], 收到: [] });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

const 问 = async (q: string, id: string = 我) => {
  const 屏: string[] = [];
  const r = await 以谁的身份(id, () => runAgent({ question: q, user: { id, name: `名${id}` }, b }, { onToken: (t: string) => 屏.push(t), onReset: () => { 屏.length = 0; } }));
  return { ...r, 屏: 屏.join("") };
};
const 调 = (名: string, args: Record<string, unknown>, id: string = 我) => 以谁的身份(id, async () => TOOL_MAP.get(名)!.run(args, { userId: id, userName: id, b, recordOffset: 0, proposals: [] } as unknown as ToolContext));

describe("1 零工具那次重答也验过再上屏", () => {
  it("重答吐工具标记：屏幕上一个字都没有，换成没答成", async () => {
    model.回答 = ["系统里没有任何客户。", '<｜DSML｜invoke name="find_person">'];
    const r = await 问("帮我看看情况");
    expect(r.屏).not.toContain("DSML");
    expect(r.text).toContain("这一步没有顺利完成");
  });
  it("重答正常：上屏一次", async () => {
    model.回答 = ["系统里没有任何客户。", "需要先查一下。"];
    const r = await 问("帮我看看情况");
    expect(r.屏).toBe("需要先查一下。");
  });
});

describe("2 某客户的联系人电话", () => {
  it("带引号、不带引号、不带「的」、称呼，都摘出名字", () => {
    for (const [q, name] of [["「蓝鲸编造」的联系人电话多少", "蓝鲸编造"], ["蓝鲸编造的联系人电话多少", "蓝鲸编造"], ["蓝鲸编造联系人电话", "蓝鲸编造"], ['"蓝鲸编造"的电话', "蓝鲸编造"], ["李老师的电话", "李老师"]])
      expect(认意图(q)?.调用[0].args, q).toEqual({ name });
  });
  it("按客户查得到", async () => {
    await 建客户("蓝鲸编造", 我);
    await 问("「蓝鲸编造」的联系人电话多少");
    expect(model.决策次数).toBe(0);
  });
  it("直达查不到时交回模型，模型换个查法查得到就照它答", async () => {
    await 建客户("蓝鲸编造", 我);
    model.决策 = [{ name: "find_person", args: '{"name":"蓝鲸编造"}' }, null];
    model.回答 = ["查到了蓝鲸编造。"];
    const r = await 问("那家蓝鲸编造的电话");
    expect(model.决策次数).toBeGreaterThan(0);
    expect(model.收到[0]).toContain("摘得可能不对");
    expect(r.text).toContain("查到了蓝鲸编造");
  });
  it("交回后仍查不到：还是固定那句未找到", async () => {
    model.回答 = ["客户不存在。"];
    const r = await 问("乌有编造的电话");
    expect(model.决策次数).toBeGreaterThan(0);
    expect(r.text).toContain("当前可访问范围内未找到");
    expect(r.text).not.toContain("客户不存在");
  });
});

describe("3 样品同义词", () => {
  it("搜样品也搜到打样，结果带原话", async () => {
    const c = await 建客户("编造甲", 我);
    await prisma.followUp.create({ data: { customerId: c.id, ownerId: 我, type: "电话沟通", title: "沟通", content: "客户在等打样结果", occurredAt: 现在 } });
    expect(JSON.stringify((await 调("search_followups", { keyword: "样品" })).data)).toContain("客户在等打样结果");
  });
});

describe("8 名字本身是一串号码的客户", () => {
  const 号 = "13900001111";
  it("看得到：按名字找到", async () => {
    await 建客户(号, 我);
    expect((await 调("find_person", { name: 号 })).data).toMatchObject({ 找到: 1 });
  });
  it("公海里的照旧打码；片段不认", async () => {
    await 建客户(号, 他, { pool: { create: { userId: 他, reason: "" } } });
    const 整 = JSON.stringify((await 调("find_person", { name: 号 })).data);
    expect(整).toContain("139****1111");
    expect(JSON.stringify((await 调("find_person", { name: "9000011" })).data)).not.toContain("139****1111");
  });
  it("看不到的人问，和这个号码不存在时一个字不差", async () => {
    await setSetting("enterprise.rule.org_scope", true); invalidateSettingsCache(); 忘掉企业版范围();
    const 前 = JSON.stringify(await 调("find_person", { name: 号 }));
    await 建客户(号, 他);
    expect(JSON.stringify(await 调("find_person", { name: 号 }))).toBe(前);
  });
});

describe("9 自己名下 0 位", () => {
  it("不说可能无权访问", async () => {
    model.决策 = [{ name: "search_customers", args: '{"scope":"mine","recycleWithinDays":7}' }, null];
    const r = await 问("我有哪些客户 7 天内要回公海", 空);
    expect(r.text).toContain("您负责的客户");
    expect(r.text).not.toContain("无权访问");
  });
});

describe("10 代词不当名字查", () => {
  it("find_person / get_customer / search_customers 传代词：回不知道指谁，不出未找到", async () => {
    for (const [name, args] of [["find_person", '{"name":"他"}'], ["get_customer", '{"name":"对方"}'], ["search_customers", '{"query":"那个人"}']]) {
      Object.assign(model, { 决策: [{ name, args }, null], 决策次数: 0, 回答: ["你指的是哪位？"], 收到: [] });
      const r = await 问("他上次说什么");
      expect(model.收到[1], name).toContain("不知道指谁");
      expect(r.text, name).toContain("哪位");
      expect(r.text, name).not.toContain("未找到");
    }
  });
  it("代词被拦的那次不算查过：模型接着说「没有任何他的记录」不上屏", async () => {
    for (const [name, args] of [["find_person", '{"name":"他"}'], ["get_customer", '{"name":"对方"}']]) {
      Object.assign(model, { 决策: [{ name, args }, null], 决策次数: 0, 回答: ["系统里没有任何他的记录。", "你指的是哪位？"], 收到: [] });
      const r = await 问("他上次说什么");
      expect(r.text, name).not.toContain("没有任何");
      expect(r.屏, name).not.toContain("没有任何");
    }
  });
});

describe("T-1236 查找余项", () => {
  it("搜「样品」：原词命中的先列，不被更新的「打样机」挤掉", async () => {
    const c = await 建客户("编造丙公司", 我);
    const 记 = (content: string, 秒: number) => prisma.followUp.create({ data: { customerId: c.id, ownerId: 我, type: "电话沟通", title: "", content, occurredAt: new Date(现在.getTime() - 秒 * 1000) } });
    await 记("在等样品", 1000);
    for (let i = 0; i < 16; i += 1) await 记(`打样机出故障 ${i}`, i);
    const r = await 调("search_followups", { keyword: "样品" });
    const d = r.data as { 总数: number; 记录: { 内容: string }[] };
    expect(d.总数).toBe(17);
    expect(d.记录).toHaveLength(15);
    expect(d.记录[0].内容).toBe("在等样品");
    expect(new Set(d.记录.map((x) => x.内容)).size).toBe(15);
  });

  it("没说哪家、哪位的电话不直达", () => {
    for (const q of ["客户联系人电话", "公司联系人电话", "公司的联系人电话", "对方的电话", "这位的电话", "这位客户的电话", "那家公司的联系方式"]) expect([q, 认意图(q)]).toEqual([q, null]);
    expect(认意图("编造甲公司联系人电话")?.调用[0].args).toEqual({ name: "编造甲公司" });
  });

  it("跟进状态写错：说写错了，不说 0 位", async () => {
    const d = (await 调("search_customers", { followStatus: "意向很高很高", mine: true })).data as { error?: string; 本人零位?: string };
    expect(d.error).toContain("没有「意向很高很高」这个取值");
    expect(d.本人零位).toBeUndefined();
    const 对 = (await 调("search_customers", { followStatus: FOLLOW_STATUSES[0].toString(), mine: true })).data as { error?: string };
    expect(对.error).toBeUndefined();
  });
});
