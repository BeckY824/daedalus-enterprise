/**
 * T-0693：录音整理被长度限制截断（finish_reason=length）。
 * 固定桩造模型回应（不连网）：整理请求关思考、预算 3000；被截断就换 8000 再来一次；两次都截断才报错，话里不叫人缩短内容。
 * 真接口冒烟见 scripts/ent-rec-summary-smoke.ts（用 c2 同一个模型；本文件只验路径）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/settings", () => ({ getSetting: async () => null, setSetting: async () => {} }));

const 原始fetch = globalThis.fetch;
type 请求体 = { max_tokens: number; thinking?: { type: string }; response_format?: unknown };
let 请求们: 请求体[] = [];
let 回应们: { finish_reason: string; content: string }[] = [];

const 好结果 = JSON.stringify({ 可总结: true, 主题: "下周三前确认预算", 做得好的: ["没有急着报价"], 要改进的: ["没约确认时间"], 下一步建议: ["周四前换案例"], 对方的回应: [] });
const 长转写 = Array.from({ length: 80 }, (_, i) => `(${String(Math.floor(i / 6)).padStart(2, "0")}:${String((i % 6) * 10).padStart(2, "0")}) 说话人 ${(i % 2) + 1}：这次拜访客户主要聊了报价和交期，对方说预算要回去再确认。`).join("\n");

beforeEach(() => {
  vi.resetModules();
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_BASE_URL = "https://relay.example.com/v1";
  process.env.LLM_MODEL = "plain-model";
  请求们 = [];
  回应们 = [];
  globalThis.fetch = (async (_url: unknown, init?: RequestInit) => {
    请求们.push(JSON.parse(String(init?.body)) as 请求体);
    const r = 回应们.shift() ?? { finish_reason: "stop", content: 好结果 };
    return new Response(JSON.stringify({ choices: [{ message: { content: r.content }, finish_reason: r.finish_reason }], usage: { prompt_tokens: 2776, completion_tokens: r.finish_reason === "length" ? 2000 : 300 } }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  globalThis.fetch = 原始fetch;
  delete process.env.LLM_API_KEY;
  vi.restoreAllMocks();
});

describe("录音整理：长度限制（T-0693）", () => {
  it("首次请求关思考、预算 3000（原来 2000 且开着思考，思维链吃光额度）", async () => {
    const { AI整理, 首次预算 } = await import("@/lib/enterprise/recording/rec-summary");
    const r = await AI整理(长转写, 2, false);
    expect(r).toMatchObject({ 可总结: true, 调了: true });
    expect(请求们).toHaveLength(1);
    expect(请求们[0].thinking).toEqual({ type: "disabled" });
    expect(请求们[0].max_tokens, `期望首次预算 ${首次预算}，实际 ${请求们[0].max_tokens}`).toBe(首次预算);
    expect(首次预算).toBeGreaterThanOrEqual(3_000);
  });

  it("第一次 finish_reason=length：换更大预算再来一次，成了就不报错（在途的整理失败草稿「重试整理」走的就是这条）", async () => {
    回应们 = [{ finish_reason: "length", content: '{"可总结": true, "主题": "半截' }, { finish_reason: "length", content: '{"可总结": true, "主题": "半截' }];
    const { AI整理, 重试预算 } = await import("@/lib/enterprise/recording/rec-summary");
    const r = await AI整理(长转写, 2, false);
    expect(r).toMatchObject({ 可总结: true, 调了: true });
    const 最后 = 请求们[请求们.length - 1];
    expect(最后.max_tokens, `最后一次期望 ${重试预算}，实际 ${最后.max_tokens}`).toBe(重试预算);
    expect(最后.thinking).toEqual({ type: "disabled" });
    // chatJSON 自己降级重试一次（只去掉 json 格式，thinking:false 仍带着）+ 我们换大预算：共 3 次请求
    expect(请求们.map((x) => x.max_tokens)).toEqual([3_000, 3_000, 8_000]);
  });

  it("两次都被截断：报错，话里不叫人缩短内容，带可重试的提示", async () => {
    回应们 = Array.from({ length: 6 }, () => ({ finish_reason: "length", content: "{" }));
    const { AI整理 } = await import("@/lib/enterprise/recording/rec-summary");
    const { 是被截断 } = await import("@/lib/llm");
    const e = await AI整理(长转写, 2, false).catch((x) => x);
    expect(是被截断(e)).toBe(true);
    expect(e.message).not.toMatch(/缩短|分成几批/);
    expect(e.message).toContain("请再试一次");
  });

  it("llm 层：finish_reason=length 的错带 被截断 标记，别的错没有", async () => {
    回应们 = [{ finish_reason: "length", content: "{" }, { finish_reason: "length", content: "{" }];
    const { chatJSON, 是被截断 } = await import("@/lib/llm");
    const e = await chatJSON("x", { maxTokens: 100 }).catch((x) => x);
    expect(是被截断(e)).toBe(true);
    expect(是被截断(new Error("AI 响应超时"))).toBe(false);
    expect(是被截断(null)).toBe(false);
  });
});
