/**
 * P2-L1j：单人单日点数硬上限（credit-meter 冻结前查）+ 计量模式下超长输入截断（llm.ts chatRaw）。
 * 用户 id 编造；授权状态直接注入；模型用 fetch 假回包。每条结尾 对账（afterEach）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 入账, 余额, 对账, 北京今日零点, 今日已用点数 } from "@/lib/enterprise/credit";
import { 计量调用, 计量回执, 今日点数用完错, 清授权缓存 } from "@/lib/enterprise/credit-meter";
import { 当前计量, 输入字符上限, 截断超长输入 } from "@/lib/enterprise/credit-meter-ctx";
import type { 授权, 授权状态 } from "@/lib/license";
import { chatMessagesJSON } from "@/lib/llm";

/** 注入时钟：整个文件的「现在」固定为加载时刻，日期一律从它推算，不写死日历日期 */
const 基准 = Date.now();
const 基 = (改: Partial<授权> = {}): 授权 => ({ 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["*"], 签发时间: new Date(基准).toISOString(), ...改 });
const 有效 = (改: Partial<授权> = {}): 授权状态 => ({ 状态: "有效", 授权: 基(改) });
const 参数 = (授权状态: 授权状态, 用户 = "u1", 点 = 5) => ({ 入口: "ai-test", 用户, 预估点数: 点, 授权状态 });
/** 跑一次，实耗固定 n 点 */
const 用掉 = (状态: 授权状态, n: number, 用户 = "u1") => 计量调用(参数(状态, 用户, Math.max(n, 1)), async () => "ok", () => n);

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基准);
  await resetDb();
  清授权缓存();
});
afterEach(async () => {
  vi.useRealTimers();
  const r = await 对账();
  expect(r, JSON.stringify(r)).toMatchObject({ 成立: true });
});

describe("单人单日点数上限", () => {
  const 状态 = () => 有效({ 单人单日点数上限: 20 });

  it("没超：已用 19 < 20 还能再用，结算后记账正常", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 用掉(状态(), 19);
    expect(await 今日已用点数("u1")).toBe(19);
    expect(await 用掉(状态(), 1)).toBe("ok");
    expect(await 余额()).toBe(80);
  });

  it("点数只记账：不执行日上限（只记账 = 不拦），超了照样放行、照样记账", async () => {
    const 记 = 有效({ 单人单日点数上限: 20, 点数月额: null, 点数只记账: true });
    await 用掉(记, 25);
    expect(await 今日已用点数("u1")).toBe(25);
    expect(await 用掉(记, 5)).toBe("ok");
    expect(await 今日已用点数("u1")).toBe(30);
    // 对照：同样的上限，不是只记账就拦
    await 入账({ 点数: 100, 来源: "月额" });
    await 用掉(状态(), 20, "u3");
    await expect(用掉(状态(), 1, "u3")).rejects.toBeInstanceOf(今日点数用完错);
  });

  it("刚好到：已用 = 20 就拒绝，fn 不跑、不冻结、余额不动，文案是「今日点数已用完」", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 用掉(状态(), 20);
    let 跑 = 0;
    const 前 = await prisma.entCreditHold.count();
    await expect(计量调用(参数(状态()), async () => (跑++, "ok"))).rejects.toBeInstanceOf(今日点数用完错);
    expect(跑).toBe(0);
    expect(await prisma.entCreditHold.count()).toBe(前);
    expect(await 余额()).toBe(80);
    const 回 = await 计量回执(计量调用(参数(状态()), async () => ({ ok: true as const })));
    expect(回).toEqual({ ok: false, error: expect.stringContaining("今日点数已用完") });
  });

  it("超了：一次结算超额到 25，之后拒绝；别的用户不受影响", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 用掉(状态(), 25);
    await expect(用掉(状态(), 1)).rejects.toBeInstanceOf(今日点数用完错);
    expect(await 用掉(状态(), 3, "u2")).toBe("ok");
  });

  it("在途冻结也算：u1 一笔冻结中 20 点，第二笔被拒；放行后结算", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    let 放: () => void = () => {};
    const 闸 = new Promise<void>((r) => (放 = r));
    const 第一笔 = 计量调用(参数(状态(), "u1", 20), async () => (await 闸, "ok"), () => 20);
    for (let i = 0; i < 50 && (await prisma.entCreditHold.count()) === 0; i++) await new Promise((r) => setTimeout(r, 20));
    await expect(用掉(状态(), 1)).rejects.toBeInstanceOf(今日点数用完错);
    放();
    await 第一笔;
    expect(await 今日已用点数("u1")).toBe(20);
  });

  it("退回的不算：失败全退后今日已用为 0", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await expect(计量调用(参数(状态(), "u1", 20), async () => { throw new Error("模型挂了"); })).rejects.toThrow("模型挂了");
    expect(await 今日已用点数("u1")).toBe(0);
    expect(await 用掉(状态(), 5)).toBe("ok");
  });

  it("跨北京零点：昨天 23:59:59.999 的结算不算今天，今天 00:00:00.000 的算", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 用掉(状态(), 20);
    await prisma.entCreditSettle.updateMany({ data: { createdAt: new Date(基准) } }); // 落库时间也用注入时钟，不靠真实时钟
    await expect(用掉(状态(), 1)).rejects.toBeInstanceOf(今日点数用完错);
    const 零点 = 北京今日零点();
    await prisma.entCreditSettle.updateMany({ data: { createdAt: new Date(零点.getTime() - 1) } });
    expect(await 今日已用点数("u1")).toBe(0);
    expect(await 用掉(状态(), 1)).toBe("ok");
    await prisma.entCreditSettle.updateMany({ where: { points: 20 }, data: { createdAt: 零点 } });
    expect(await 今日已用点数("u1")).toBe(21);
    await expect(用掉(状态(), 1)).rejects.toBeInstanceOf(今日点数用完错);
  });

  it("北京日界按固定 UTC+8：UTC 15:59 与 16:00 分属两个北京日", () => {
    const 零 = 北京今日零点(new Date(基准)).getTime();
    const a = 北京今日零点(new Date(零 + 86400e3 - 1));
    const b = 北京今日零点(new Date(零 + 86400e3));
    expect(a).toEqual(new Date(零));
    expect(b).toEqual(new Date(零 + 86400e3));
  });

  it("授权没写上限（不限）：用多少都不拦", async () => {
    await 入账({ 点数: 500, 来源: "月额" });
    await 用掉(有效(), 300);
    expect(await 用掉(有效(), 10)).toBe("ok");
    await 用掉(有效({ 单人单日点数上限: null }), 10);
  });

  it("非计量模式（无授权 / 没写点数）：写了上限也不查、不拦、账本 0 行", async () => {
    const 不计量: 授权状态[] = [{ 状态: "缺失", 原因: "x" }, 有效({ 点数月额: null, 点数只记账: false, 单人单日点数上限: 1 })];
    for (const s of 不计量) expect(await 用掉(s, 50)).toBe("ok");
    expect(await prisma.entCreditHold.count()).toBe(0);
    expect(await prisma.entCreditSettle.count()).toBe(0);
  });
});

describe("超长输入截断", () => {
  const 原 = globalThis.fetch;
  let 请求体: Array<{ messages: Array<{ role: string; content: string }> }> = [];
  beforeEach(() => {
    process.env.LLM_API_KEY = "test-key";
    process.env.LLM_BASE_URL = "https://relay.invalid/v1";
    process.env.LLM_MODEL = "m";
    请求体 = [];
    globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
      请求体.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"a":1}' }, finish_reason: "stop" }], usage: { total_tokens: 100 } }), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = 原;
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_BASE_URL;
    delete process.env.LLM_MODEL;
  });
  const 长 = (c: string, n: number) => c.repeat(n);
  const 消息 = () => [
    { role: "system" as const, content: "SYS" },
    { role: "user" as const, content: 长("老", 30_000) },
    { role: "assistant" as const, content: 长("答", 30_000) },
    { role: "user" as const, content: 长("中", 20_000) },
    { role: "assistant" as const, content: "上轮回答" },
    { role: "user" as const, content: "最后一问" },
  ];

  it("计量模式：超 6 万字符，截最早的历史，留 system 和最后一条 user，标已截断", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    let 标: boolean | undefined;
    await 计量调用(参数(有效()), async () => {
      await chatMessagesJSON(消息());
      标 = 当前计量()?.已截断;
    });
    const 发 = 请求体[0].messages;
    expect(标).toBe(true);
    expect(发[0]).toEqual({ role: "system", content: "SYS" });
    expect(发.at(-1)).toEqual({ role: "user", content: "最后一问" });
    expect(发.reduce((n, m) => n + m.content.length, 0)).toBeLessThanOrEqual(输入字符上限);
    expect(发.some((m) => m.content.startsWith("老"))).toBe(false);
  });

  it("计量模式：没超上限不动、不标已截断", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    let 标: boolean | undefined;
    await 计量调用(参数(有效()), async () => {
      await chatMessagesJSON([{ role: "system", content: "S" }, { role: "user", content: 长("短", 59_000) }]);
      标 = 当前计量()?.已截断;
    });
    expect(请求体[0].messages).toHaveLength(2);
    expect(标).toBeFalsy();
  });

  it("非计量模式（无计量上下文，c2 现状）：同样的超长输入一字不动", async () => {
    const m = 消息();
    await chatMessagesJSON(m);
    expect(请求体[0].messages).toEqual(m);
    expect(请求体[0].messages).toHaveLength(6);
  });

  it("非计量模式（授权有效但没写点数）：不截断，账本 0 行", async () => {
    await 计量调用(参数(有效({ 点数月额: null, 点数只记账: false })), async () => {
      await chatMessagesJSON(消息());
    });
    expect(请求体[0].messages).toHaveLength(6);
    expect(await prisma.entCreditHold.count()).toBe(0);
  });

  it("截断函数：丢带 tool_calls 的 assistant 时连带 tool 结果，不留孤儿；system 与最后 user 不丢", () => {
    const ms = [
      { role: "system", content: "S" },
      { role: "assistant", content: null, tool_calls: [{ id: "1" }] },
      { role: "tool", content: 长("工", 70_000) },
      { role: "user", content: "问" },
    ];
    const r = 截断超长输入(ms);
    expect(r.map((m) => m.role)).toEqual(["system", "user"]);
  });

  it("截断函数：assistant 的 tool_calls 参数也算字数——正文很短、参数 7 万字符也要被丢", () => {
    const ms = [
      { role: "system", content: "S" },
      { role: "assistant", content: null, tool_calls: [{ id: "1", function: { name: "查", arguments: 长("参", 70_000) } }] },
      { role: "tool", content: "好" },
      { role: "user", content: "问" },
    ];
    const r = 截断超长输入(ms);
    expect(r.map((m) => m.role)).toEqual(["system", "user"]);
    // 参数不超上限时不动
    const 小 = [{ role: "system", content: "S" }, { role: "assistant", content: null, tool_calls: [{ id: "1", function: { name: "查", arguments: "{}" } }] }, { role: "user", content: "问" }];
    expect(截断超长输入(小)).toBe(小);
  });

  it("截断函数：只有 system + 一条超长 user 时丢不动，原样返回", () => {
    const ms = [{ role: "system", content: "S" }, { role: "user", content: 长("长", 70_000) }];
    expect(截断超长输入(ms)).toBe(ms);
  });
});
