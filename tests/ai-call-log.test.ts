/**
 * 1214A-09 AI 调用明细：每次真调模型记一行（谁、功能、模型、输入 / 输出 token、实数还是估的），只记录。
 * 假模型接口（换 globalThis.fetch），真测试库；没有计量授权（授权状态注入「缺失」）时回答、请求体和以前一字不差。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 等记完, 在用量里, 算用量 } from "@/lib/ai-call-log";
import { 计量调用 } from "@/lib/enterprise/credit-meter";
import { chatMessagesJSON, chatTextStream, chatTools } from "@/lib/llm";
import { AI整理名片 } from "@/lib/card-scan/server/ai-call";
import { 读操作日志 } from "@/lib/enterprise/log-read";
import { aiUsageThisMonth } from "@/lib/ai-usage";
import { 汇总调用明细, 北京日, 打印汇总 } from "@/lib/ai-call-report-core";

vi.mock("@/lib/settings", async (原) => ({ ...(await 原<object>()), getSetting: async () => null }));

const 原始fetch = globalThis.fetch;
const 回应 = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const 流 = (块们: unknown[]) => new Response(块们.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + "data: [DONE]\n\n", { status: 200, headers: { "content-type": "text/event-stream" } });
const 请求体们: Record<string, unknown>[] = [];
const 装 = (出: () => Response) => {
  globalThis.fetch = (async (_u: string, init: RequestInit) => {
    请求体们.push(JSON.parse(String(init.body)));
    return 出();
  }) as typeof fetch;
};
const 无授权 = { 状态: "缺失" as const, 原因: "x" };
type 行 = { userId: string; userName: string; entityId: string | null; d: { 模型: string; 输入: number; 输出: number; 估: boolean; 入口?: string } };
async function 明细行们(): Promise<行[]> {
  await 等记完();
  const rows = await raw.auditLog.findMany({ where: { action: "ai_call" }, orderBy: { at: "asc" } });
  return rows.map((r) => ({ userId: r.userId, userName: r.userName, entityId: r.entityId, d: JSON.parse(r.detail ?? "{}") }));
}

beforeEach(async () => {
  await resetDb();
  vi.resetModules();
  请求体们.length = 0;
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_BASE_URL = "https://relay.example.com/v1";
  process.env.LLM_MODEL = "m-test";
});
afterEach(() => {
  globalThis.fetch = 原始fetch;
  delete process.env.LLM_API_KEY;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("算用量", () => {
  it("有 prompt / completion 是实数；只有合计拆不开按估；都没有按字符估", () => {
    expect(算用量({ prompt_tokens: 120, completion_tokens: 30 }, 999, 999)).toEqual({ 输入: 120, 输出: 30, 估: false });
    expect(算用量({ total_tokens: 100 }, 0, 20)).toEqual({ 输入: 90, 输出: 10, 估: true });
    expect(算用量(undefined, 10, 11)).toEqual({ 输入: 5, 输出: 6, 估: true });
    expect(算用量({ prompt_tokens: -3, completion_tokens: Infinity }, 4, 4)).toEqual({ 输入: 2, 输出: 2, 估: true });
  });
});

describe("非流式：chatMessagesJSON / chatTools", () => {
  it("带 usage：记实数；功能取 opts.feature，没有入口上下文时记系统", async () => {
    装(() => 回应({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }], usage: { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 } }));
    const out = await chatMessagesJSON([{ role: "user", content: "abcdefghij" }], { feature: "parse" });
    expect(out).toEqual({ ok: true });
    const 们 = await 明细行们();
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ userId: "system", entityId: "parse", d: { 模型: "m-test", 输入: 120, 输出: 30, 估: false } });
  });

  it("不带 usage：按字符估并标估（输入 10 字 → 5，输出 11 字 → 6）", async () => {
    装(() => 回应({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }] }));
    await chatMessagesJSON([{ role: "user", content: "abcdefghij" }], { feature: "brief" });
    const 们 = await 明细行们();
    expect(们).toHaveLength(1);
    expect(们[0].d).toMatchObject({ 输入: 5, 输出: 6, 估: true });
  });

  it("chatTools：带 usage 记实数；不带 usage 时输出算上工具调用的字符", async () => {
    const 调 = [{ id: "c1", type: "function", function: { name: "f", arguments: "{}" } }];
    装(() => 回应({ choices: [{ message: { content: "", tool_calls: 调 }, finish_reason: "tool_calls" }], usage: { prompt_tokens: 50, completion_tokens: 7 } }));
    await chatTools([{ role: "user", content: "hi" }], [], { feature: "ask" });
    装(() => 回应({ choices: [{ message: { content: "ab", tool_calls: 调 }, finish_reason: "tool_calls" }] }));
    await chatTools([{ role: "user", content: "hi" }], [], { feature: "ask" });
    const 们 = await 明细行们();
    // 同一毫秒写入的行次序不定：按「是不是估的」各取一行
    const 实 = 们.filter((x) => !x.d.估);
    const 估 = 们.filter((x) => x.d.估);
    expect(实).toHaveLength(1);
    expect(估).toHaveLength(1);
    expect(实[0].d).toMatchObject({ 输入: 50, 输出: 7 });
    expect(估[0].d.输出).toBe(Math.ceil((2 + JSON.stringify(调).length) / 2));
  });

  it("重试也各算一次：第一次回坏 JSON、修一次，记两行", async () => {
    let n = 0;
    装(() => 回应({ choices: [{ message: { content: n++ === 0 ? "不是json" : '{"a":1}' }, finish_reason: "stop" }], usage: { prompt_tokens: 10, completion_tokens: 2 } }));
    expect(await chatMessagesJSON([{ role: "user", content: "x" }], { feature: "parse" })).toEqual({ a: 1 });
    expect(await 明细行们()).toHaveLength(2);
  });
});

describe("流式：chatTextStream", () => {
  it("没授权不带 stream_options；回包没 usage 按字符估，标估", async () => {
    装(() => 流([{ choices: [{ delta: { content: "你好" } }] }, { choices: [{ delta: { content: "世界" }, finish_reason: "stop" }] }]));
    const t = await chatTextStream([{ role: "user", content: "abcdefghij" }], { feature: "ask" }, () => {});
    expect(t).toBe("你好世界");
    expect(请求体们[0].stream).toBe(true);
    expect("stream_options" in 请求体们[0]).toBe(false);
    const 们 = await 明细行们();
    expect(们).toHaveLength(1);
    expect(们[0].d).toMatchObject({ 输入: 5, 输出: 2, 估: true });
  });

  it("中转站自己回了 usage 就记实数", async () => {
    装(() => 流([{ choices: [{ delta: { content: "好" }, finish_reason: "stop" }] }, { choices: [], usage: { prompt_tokens: 80, completion_tokens: 9 } }]));
    await chatTextStream([{ role: "user", content: "x" }], { feature: "ask" }, () => {});
    expect((await 明细行们())[0].d).toMatchObject({ 输入: 80, 输出: 9, 估: false });
  });

  it("响应不是事件流（一次性 JSON）也记", async () => {
    装(() => 回应({ choices: [{ message: { content: "整段" } }], usage: { prompt_tokens: 3, completion_tokens: 4 } }));
    expect(await chatTextStream([{ role: "user", content: "x" }], { feature: "ask" }, () => {})).toBe("整段");
    expect((await 明细行们())[0].d).toMatchObject({ 输入: 3, 输出: 4, 估: false });
  });
});

describe("入口上下文：计量调用（没授权）", () => {
  it("多步问答每步一行，都记在这个入口和这个人名下；返回值、请求体不变", async () => {
    const 人 = await raw.user.create({ data: { email: "u1@x", name: "测试甲", title: "", role: "SALES", password: "x" } });
    装(() => 回应({ choices: [{ message: { content: "", tool_calls: [] }, finish_reason: "stop" }], usage: { prompt_tokens: 11, completion_tokens: 2 } }));
    const 返回 = await 计量调用({ 入口: "ai-ask", 用户: 人.id, 预估点数: 1, 授权状态: 无授权 }, async () => {
      await chatTools([{ role: "user", content: "q" }], [], { feature: "ask" });
      await chatTools([{ role: "user", content: "q2" }], [], { feature: "ask" });
      return "回答";
    });
    expect(返回).toBe("回答");
    const 们 = await 明细行们();
    expect(们).toHaveLength(2);
    for (const x of 们) expect(x).toMatchObject({ userId: 人.id, userName: "测试甲", entityId: "ai-ask", d: { 入口: "ask", 输入: 11, 输出: 2, 估: false } });
    // 没授权：不冻结、不扣点（计量表一行不多）
    expect(await raw.entCreditHold.count()).toBe(0);
    // 请求体：没有计量模式才有的字段
    for (const b of 请求体们) expect(Object.keys(b).sort()).toEqual(["messages", "model", "max_tokens", "temperature", "tool_choice", "tools"].filter((k) => k in b).sort());
    expect(请求体们.every((b) => !("stream_options" in b))).toBe(true);
  });

  it("谁取不到（函数抛错）：记在「系统」名下，回答照常", async () => {
    装(() => 回应({ choices: [{ message: { content: "{}" }, finish_reason: "stop" }] }));
    const r = await 计量调用({ 入口: "ai-parse", 用户: async () => { throw new Error("没登录"); }, 预估点数: 1, 授权状态: 无授权 }, () => chatMessagesJSON([{ role: "user", content: "x" }], {}));
    expect(r).toEqual({});
    expect((await 明细行们())[0]).toMatchObject({ userId: "system", entityId: "ai-parse" });
  });

  it("嵌套沿用外层入口", async () => {
    装(() => 回应({ choices: [{ message: { content: "{}" }, finish_reason: "stop" }] }));
    await 在用量里({ 功能: "外", 谁: { id: "u", name: "甲" } }, () => 在用量里({ 功能: "内", 谁: { id: "v", name: "乙" } }, () => chatMessagesJSON([{ role: "user", content: "x" }], {})));
    expect((await 明细行们())[0]).toMatchObject({ userId: "u", entityId: "外" });
  });
});

describe("记录失败 / 托管版 / 隐私", () => {
  it("写库失败：回答照常返回，调用方不用等，不抛", async () => {
    装(() => 回应({ choices: [{ message: { content: '{"ok":1}' }, finish_reason: "stop" }] }));
    vi.spyOn(raw.auditLog, "create").mockRejectedValue(new Error("库塌了"));
    const warn = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await chatMessagesJSON([{ role: "user", content: "x" }], { feature: "parse" })).toEqual({ ok: 1 });
    await 等记完();
    expect(warn).toHaveBeenCalled();
  });

  it("托管版（MULTI_TENANT=1）不记：那边的账在网关", async () => {
    vi.stubEnv("MULTI_TENANT", "1");
    装(() => 回应({ choices: [{ message: { content: "{}" }, finish_reason: "stop" }] }));
    await chatMessagesJSON([{ role: "user", content: "x" }], { feature: "parse" });
    expect(await 明细行们()).toHaveLength(0);
  });

  it("不存问题和回答原文：detail 只有数字 / 标记字段（T-0651 起多了 结果 / finish_reason / 耗时ms）", async () => {
    装(() => 回应({ choices: [{ message: { content: '{"客户":"张三 13800000000"}' }, finish_reason: "stop" }] }));
    await chatMessagesJSON([{ role: "user", content: "问：张三 13800000000" }], { feature: "parse" });
    await 等记完();
    const r = await raw.auditLog.findFirstOrThrow({ where: { action: "ai_call" } });
    expect(r.summary + (r.detail ?? "")).not.toMatch(/张三|1380000/);
    expect(Object.keys(JSON.parse(r.detail ?? "{}")).sort()).toEqual(["估", "模型", "输入", "输出", "结果", "finish_reason", "耗时ms"].sort());
  });

  it("明细不进操作日志列表，也不计入 ai_use 次数", async () => {
    装(() => 回应({ choices: [{ message: { content: "{}" }, finish_reason: "stop" }] }));
    await chatMessagesJSON([{ role: "user", content: "x" }], { feature: "parse" });
    await 等记完();
    await raw.auditLog.create({ data: { userId: "a", userName: "甲", action: "update", entity: "Customer", summary: "改了" } });
    expect((await 读操作日志({ 全部: true } as never)).map((r) => r.action)).toEqual(["update"]);
    expect((await aiUsageThisMonth()).find((x) => x.feature === "parse")?.count).toBe(0);
  });
});

describe("名片整理（不走 llm.ts 的入口）", () => {
  it("回包带 usage 记实数，功能 card，记在入口给的人名下", async () => {
    const 抓 = (async () => 回应({ choices: [{ message: { content: "null" } }], usage: { prompt_tokens: 300, completion_tokens: 20 } })) as unknown as typeof fetch;
    await 在用量里({ 功能: "card", 谁: { id: "u9", name: "丙" } }, () =>
      AI整理名片([{ 行号: 1, 文: "示例", 字号: 5, 位: "中", 面: 0, 联系方式: false } as never], ["制造"], { 抓, cfg: { baseUrl: "https://x/v1", apiKey: "k", model: "card-m" } as never }),
    );
    const 们 = await 明细行们();
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ userId: "u9", entityId: "card", d: { 模型: "card-m", 输入: 300, 输出: 20, 估: false } });
  });
});

describe("汇总脚本的纯函数", () => {
  it("按北京日 / 功能 / 模型汇总，起止半开区间，估算单列", () => {
    const 起 = 946_684_800_000; // 固定瞬间（UTC 零点），不读钟
    const 行 = (偏移时: number, 功能: string, d: object) => ({ at: 起 + 偏移时 * 3600_000, 功能, detail: JSON.stringify(d) });
    const s = 汇总调用明细(
      [
        行(0, "ai-ask", { 模型: "a", 输入: 10, 输出: 2, 估: false }),
        行(1, "ai-ask", { 模型: "a", 输入: 4, 输出: 1, 估: true }),
        行(17, "ai-parse", { 模型: "b", 输入: 5, 输出: 5, 估: false }), // UTC 17:00 = 北京次日 01:00
        行(48, "ai-ask", { 模型: "a", 输入: 99, 输出: 99, 估: false }), // 止点之外
        { at: 起, 功能: "x", detail: "坏的" },
      ],
      起,
      起 + 24 * 3600_000 * 2,
    );
    expect(s.合计).toEqual({ 次数: 3, 输入: 19, 输出: 8, 估次数: 1 });
    expect(s.按功能["ai-ask"]).toEqual({ 次数: 2, 输入: 14, 输出: 3, 估次数: 1 });
    expect(Object.keys(s.按天).sort()).toEqual([北京日(起), 北京日(起 + 17 * 3600_000)].sort());
    expect(s.按模型.b.次数).toBe(1);
    expect(打印汇总(s)).toContain("按模型");
  });
});
