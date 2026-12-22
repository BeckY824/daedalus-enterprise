/**
 * T-0651：AI 调用明细（AuditLog action=ai_call）加结果标记。
 * 之前只存模型和 token，T-0693（录音整理 finish_reason=length）、T-0695（X³ 整轮本地抛错）只能靠服务日志倒查。
 * 现在每行带 结果（成功 / 截断 / 超时 / 上游5xx / 429 / 上游4xx / 连不上 / 中断 / 本地出错）、finish_reason、耗时ms；
 * 失败的调用也记一行；runAgent 整轮本地抛错补一行「本地出错」（带错误类型，不带栈和内容）。
 * 假模型接口（换 globalThis.fetch），真测试库；不写死日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 等记完, 在用量里, 记输入字符, 记调用, 记调用失败, 整轮失败也记 } from "@/lib/ai-call-log";
import { chatMessagesJSON, chatTextStream, chatTools } from "@/lib/llm";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 汇总调用明细, 汇总结果, 打印结果 } from "@/lib/ai-call-report-core";

vi.mock("@/lib/settings", async (原) => ({ ...(await 原<object>()), getSetting: async () => null }));

const 原始fetch = globalThis.fetch;
const 回应 = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const 块流 = (块们: unknown[], 带结束 = true) =>
  new Response(块们.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + (带结束 ? "data: [DONE]\n\n" : ""), { status: 200, headers: { "content-type": "text/event-stream" } });
const 装 = (出: () => Response | Promise<Response>) => {
  globalThis.fetch = (async () => 出()) as typeof fetch;
};
type 明细 = { entityId: string | null; userId: string; d: Record<string, unknown> };
async function 明细们(): Promise<明细[]> {
  await 等记完();
  await (await import("@/lib/ai-call-log")).等记完(); // resetModules 之后动态引的模块是另一份实例，两边都等
  const rows = await raw.auditLog.findMany({ where: { action: "ai_call" }, orderBy: { at: "asc" } });
  return rows.map((r) => ({ entityId: r.entityId, userId: r.userId, d: JSON.parse(r.detail ?? "{}") }));
}

beforeEach(async () => {
  await resetDb();
  vi.resetModules();
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_BASE_URL = "https://relay.example.com/v1";
  process.env.LLM_MODEL = "m-test";
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  globalThis.fetch = 原始fetch;
  delete process.env.LLM_API_KEY;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("成功的调用也带 结果 / finish_reason / 耗时ms", () => {
  it("正常 stop：结果 成功、finish_reason stop、耗时是非负数；不含回答原文", async () => {
    装(() => 回应({ choices: [{ message: { content: '{"秘密":"客户张三"}' }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 5 } }));
    await chatMessagesJSON([{ role: "user", content: "问题原文XYZ" }], { feature: "parse" });
    const 们 = await 明细们();
    expect(们).toHaveLength(1);
    expect(们[0].d).toMatchObject({ 结果: "成功", finish_reason: "stop", 模型: "m-test" });
    expect(typeof 们[0].d.耗时ms).toBe("number");
    expect(Number(们[0].d.耗时ms)).toBeGreaterThanOrEqual(0);
    expect(JSON.stringify(们[0].d)).not.toMatch(/张三|XYZ/);
  });
});

describe("失败的调用记一行", () => {
  it("非流式 finish_reason=length（T-0693）：结果 截断，finish_reason 记 length，调用方照旧收到 被截断 错", async () => {
    装(() => 回应({ choices: [{ message: { content: '{"半截' }, finish_reason: "length" }], usage: { prompt_tokens: 100, completion_tokens: 3000 } }));
    await expect(chatMessagesJSON([{ role: "user", content: "x" }], { feature: "brief" })).rejects.toMatchObject({ 被截断: true });
    const 们 = await 明细们();
    // chatMessagesJSON 对截断会降级再来一次（原行为没动），两次都截断就是两行
    expect(们.length).toBeGreaterThanOrEqual(1);
    for (const r of 们) expect(r.d).toMatchObject({ 结果: "截断", finish_reason: "length", 输出: 3000 });
  });

  it("上游 503（重发后仍 503）：只记一行，结果 上游5xx、状态 503、token 0", async () => {
    let 次 = 0;
    装(() => { 次 += 1; return new Response("bad gateway body 内容不该进记录", { status: 503 }); });
    await expect(chatTools([{ role: "user", content: "x" }], [], { feature: "ask" })).rejects.toMatchObject({ status: 503 });
    expect(次).toBe(2); // 原来的「5xx 重发一次」没动
    const 们 = await 明细们();
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ entityId: "ask", d: { 结果: "上游5xx", 状态: 503, 输入: 0, 输出: 0, 模型: "m-test" } });
    expect(typeof 们[0].d.耗时ms).toBe("number");
    expect(JSON.stringify(们[0].d)).not.toMatch(/内容不该进记录/);
  });

  it("上游 429：结果 429；上游 401：结果 上游4xx", async () => {
    装(() => new Response("slow down", { status: 429 }));
    await expect(chatMessagesJSON([{ role: "user", content: "x" }], { feature: "parse" })).rejects.toMatchObject({ status: 429 });
    装(() => new Response("bad key", { status: 401 }));
    await expect(chatMessagesJSON([{ role: "user", content: "x" }], { feature: "parse" })).rejects.toMatchObject({ status: 401 });
    const 们 = await 明细们();
    expect(们).toHaveLength(2);
    expect(们.find((r) => r.d.结果 === "429")?.d.状态).toBe(429);
    expect(们.find((r) => r.d.结果 === "上游4xx")?.d.状态).toBe(401);
  });

  it("超时（fetch 抛 TimeoutError）：结果 超时；调用方照旧收到超时错", async () => {
    装(() => { throw new DOMException("timed out", "TimeoutError"); });
    await expect(chatMessagesJSON([{ role: "user", content: "x" }], { feature: "parse", timeoutMs: 1000 })).rejects.toThrow(/超时/);
    const 们 = await 明细们();
    expect(们).toHaveLength(1);
    expect(们[0].d).toMatchObject({ 结果: "超时", 输入: 0, 输出: 0 });
  });

  it("连不上（fetch 抛网络错）：结果 连不上", async () => {
    装(() => { throw new TypeError("fetch failed"); });
    await expect(chatMessagesJSON([{ role: "user", content: "x" }], { feature: "parse" })).rejects.toThrow(/连不上/);
    expect((await 明细们())[0].d).toMatchObject({ 结果: "连不上" });
  });

  it("人点停（AbortError）不算失败，不记", async () => {
    装(() => { throw new DOMException("aborted", "AbortError"); });
    await expect(chatMessagesJSON([{ role: "user", content: "x" }], { feature: "parse" })).rejects.toMatchObject({ name: "AbortError" });
    expect(await 明细们()).toHaveLength(0);
  });

  it("流式：finish_reason=length 的流记 截断；写到一半没结束标记的流记 中断", async () => {
    装(() => 块流([{ choices: [{ delta: { content: "半截" }, finish_reason: null }] }, { choices: [{ delta: {}, finish_reason: "length" }] }]));
    await expect(chatTextStream([{ role: "user", content: "x" }], { feature: "ask" }, () => {})).rejects.toThrow();
    装(() => 块流([{ choices: [{ delta: { content: "写到一半" }, finish_reason: null }] }], false));
    await expect(chatTextStream([{ role: "user", content: "x" }], { feature: "ask" }, () => {})).rejects.toThrow();
    const 们 = await 明细们();
    expect(们).toHaveLength(2);
    expect(们.find((r) => r.d.结果 === "截断")?.d.finish_reason).toBe("length");
    expect(们.find((r) => r.d.结果 === "中断")?.d.finish_reason).toBeUndefined();
  });

  it("流式正常结束：结果 成功、finish_reason stop", async () => {
    装(() => 块流([{ choices: [{ delta: { content: "好" }, finish_reason: null }] }, { choices: [{ delta: {}, finish_reason: "stop" }] }]));
    await chatTextStream([{ role: "user", content: "x" }], { feature: "ask" }, () => {});
    expect((await 明细们())[0].d).toMatchObject({ 结果: "成功", finish_reason: "stop" });
  });

  it("入口上下文里的失败记到该功能和那个人名下", async () => {
    const u = await prisma.user.create({ data: { id: "qa-0651", email: "qa0651@example.invalid", name: "QA", password: "unused", role: "SALES" } });
    装(() => new Response("x", { status: 502 }));
    await 在用量里({ 功能: "ai-ask", 谁: u.id }, async () => {
      await expect(chatTools([{ role: "user", content: "x" }], [], { feature: "ask" })).rejects.toBeTruthy();
    });
    const 们 = await 明细们();
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ userId: u.id, entityId: "ai-ask", d: { 结果: "上游5xx", 入口: "ask" } });
  });
});

describe("runAgent 整轮本地抛错（T-0695）补一行 本地出错", () => {
  it("本地抛 TypeError：一行 结果 本地出错、错误类型 TypeError、整轮 true；原错照旧抛出；不含内容", async () => {
    const u = await prisma.user.create({ data: { id: "qa-0651b", email: "qa0651b@example.invalid", name: "QB", password: "unused", role: "SALES" } });
    const { runAgent } = await import("@/lib/agent/run");
    // b 缺失 → runAgent 里读 b.projectMode 抛 TypeError（本地错，一次模型都没调）
    await expect(runAgent({ question: "问题原文里有客户名王五", user: { id: u.id, name: "QB" }, b: undefined as never })).rejects.toBeInstanceOf(TypeError);
    const 们 = await 明细们();
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ userId: u.id, entityId: "agent", d: { 结果: "本地出错", 错误类型: "TypeError", 整轮: true, 输入: 0, 输出: 0 } });
    const 文 = JSON.stringify(们[0].d);
    expect(文).not.toMatch(/王五|projectMode|at /); // 没有 message、没有栈、没有问题原文
  });

  it("整轮因网络错（fetch 一律抛 TypeError，llm.ts 改抛无 status 的「连不上」）：调用层已记「连不上」，不再补整轮行", async () => {
    装(() => { throw new TypeError("fetch failed"); });
    const { runAgent } = await import("@/lib/agent/run");
    const u = await prisma.user.create({ data: { id: "qa-0651d", email: "qa0651d@example.invalid", name: "QD", password: "unused", role: "SALES" } });
    await expect(runAgent({ question: "查一下", user: { id: u.id, name: "QD" }, b: DEFAULT_BUSINESS })).rejects.toThrow(/连不上/);
    const 们 = await 明细们();
    expect(们.filter((r) => r.d.整轮)).toHaveLength(0);
    expect(们.filter((r) => r.d.结果 === "连不上").length).toBeGreaterThanOrEqual(1);
  });

  it("流读断（非超时、没人停）：抛「回答写到一半断了」，调用层已记「中断」，整轮不再补", async () => {
    装(() => new Response(new ReadableStream({
      start(c) { c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "写到" }, finish_reason: null }] })}\n\n`)); },
      pull() { throw new TypeError("terminated"); },
    }), { status: 200, headers: { "content-type": "text/event-stream" } }));
    const 包 = 整轮失败也记(async (_入: unknown) => chatTextStream([{ role: "user", content: "x" }], { feature: "ask" }, () => {}), "agent");
    await expect(包({ user: { id: "system", name: "系统" } })).rejects.toThrow(/断了/);
    const 们 = await 明细们();
    expect(们.filter((r) => r.d.整轮)).toHaveLength(0);
    expect(们.filter((r) => r.d.结果 === "中断").length).toBeGreaterThanOrEqual(1);
  });

  it("人点停且已写出字：该行结果不是「中断」（人停不算失败），汇总里也不进失败", async () => {
    装(() => new Response(new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "第一段" }, finish_reason: null }] })}\n\n`));
        c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "第二段" }, finish_reason: null }] })}\n\n`));
      },
      pull() { throw new DOMException("aborted", "AbortError"); },
    }), { status: 200, headers: { "content-type": "text/event-stream" } }));
    await expect(chatTextStream([{ role: "user", content: "x" }], { feature: "ask" }, () => {})).rejects.toMatchObject({ name: "AbortError" });
    const 们 = await 明细们();
    expect(们).toHaveLength(1);
    expect(们[0].d.结果).not.toBe("中断");
    expect(们[0].d.结果).toBe("人停");
    // 汇总结果里这行不进任何失败格：没有 中断 / 整轮本地出错 / 截断 等
    const 库行 = await raw.auditLog.findMany({ where: { action: "ai_call" } });
    const 汇 = 汇总结果(库行.map((r) => ({ at: r.at, 功能: r.entityId ?? "", detail: r.detail })), 0, Number.MAX_SAFE_INTEGER);
    const 果们 = Object.values(汇).flatMap((g) => Object.keys(g));
    expect(果们).toEqual(["人停"]);
    expect(果们).not.toContain("中断");
    expect(果们).not.toContain("整轮本地出错");
  });

  it("JSON 协议调用被截断（降级重试又截断）：调用层已记「截断」，整轮不再补「本地出错」", async () => {
    装(() => 回应({ choices: [{ message: { content: '{"半截' }, finish_reason: "length" }], usage: { prompt_tokens: 100, completion_tokens: 3000 } }));
    const 包 = 整轮失败也记(async (_入: unknown) => chatMessagesJSON([{ role: "user", content: "x" }], { feature: "ask" }), "agent");
    await expect(包({ user: { id: "system", name: "系统" } })).rejects.toMatchObject({ 被截断: true });
    const 们 = await 明细们();
    expect(们.filter((r) => r.d.整轮)).toHaveLength(0);
    expect(们.filter((r) => r.d.结果 === "截断").length).toBeGreaterThanOrEqual(1);
  });

  it("整轮因人点停（signal 已中止）抛错：不补记", async () => {
    const { runAgent } = await import("@/lib/agent/run");
    const ac = new AbortController();
    ac.abort();
    await expect(runAgent({ question: "q", user: { id: "u1", name: "U" }, b: undefined as never }, { signal: ac.signal } as never)).rejects.toBeTruthy();
    expect(await 明细们()).toHaveLength(0);
  });

  it("整轮由上游错误引起（带 status 的错，模型调用层已记过）：不重复补记", async () => {
    vi.doMock("@/lib/llm", async (原) => ({
      ...(await 原<object>()),
      chatTools: async () => { throw Object.assign(new Error("接口返回 503"), { status: 503 }); },
      chatMessagesJSON: async () => { throw Object.assign(new Error("接口返回 503"), { status: 503 }); },
    }));
    const { runAgent } = await import("@/lib/agent/run");
    const u = await prisma.user.create({ data: { id: "qa-0651c", email: "qa0651c@example.invalid", name: "QC", password: "unused", role: "SALES" } });
    await expect(runAgent({ question: "查一下", user: { id: u.id, name: "QC" }, b: DEFAULT_BUSINESS })).rejects.toBeTruthy();
    expect((await 明细们()).filter((r) => r.d.整轮)).toHaveLength(0);
    vi.doUnmock("@/lib/llm");
  });
});

describe("实际用的模型以挂在 res 上的为准（T-0705 备用模型换过模型时）", () => {
  it("记输入字符带了模型：记调用传的主模型名被覆盖", async () => {
    const 钟 = 1_000_000_000_000;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(钟);
    const res = new Response("{}");
    记输入字符(res, 10, 钟 - 50, "m-fallback");
    记调用(res, undefined, 4, "m-primary", "parse", undefined, "stop");
    记调用失败({ status: 503 }, "m-primary", "parse", 钟);
    vi.useRealTimers();
    const 们 = await 明细们();
    expect(们).toHaveLength(2);
    expect(们.find((r) => r.d.结果 === "成功")?.d).toMatchObject({ 模型: "m-fallback", finish_reason: "stop" });
    expect(Number(们.find((r) => r.d.结果 === "成功")?.d.耗时ms)).toBe(50);
    expect(们.find((r) => r.d.结果 === "上游5xx")?.d.模型).toBe("m-primary"); // 失败记的是那次发出去的模型（chatRaw 里按当次 opts.model 取）
  });
});

describe("汇总：结果分布，整轮行不算调用", () => {
  const t = 1_000_000_000_000; // 固定毫秒数，不依赖钟
  const 行 = (功能: string, d: object) => ({ at: t, 功能, detail: JSON.stringify({ 模型: "m", 输入: 1, 输出: 1, 估: false, ...d }) });
  it("老行（没有 结果）按成功；整轮行单列且不进次数", () => {
    const 们 = [行("a", {}), 行("a", { 结果: "截断" }), 行("a", { 结果: "超时", 输入: 0, 输出: 0 }), 行("agent", { 整轮: true, 结果: "本地出错", 输入: 0, 输出: 0 })];
    expect(汇总调用明细(们, t - 1, t + 1).合计.次数).toBe(3);
    const m = 汇总结果(们, t - 1, t + 1);
    expect(m).toEqual({ a: { 成功: 1, 截断: 1, 超时: 1 }, agent: { 整轮本地出错: 1 } });
    expect(打印结果(m)).toContain("整轮本地出错 1");
  });
});
