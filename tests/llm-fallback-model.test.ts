/**
 * T-0705 备用模型：主模型超时 / 5xx 重发仍失败 / 429 时，若设了 LLM_FALLBACK_MODEL，换备用模型再发一次。
 * 4xx 参数错、人点停不换；不设变量行为不变；备用也失败时报主模型那次的原错误话术。
 * fetch 打桩，不连真接口。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/settings", () => ({ getSetting: async () => null, setSetting: async () => {} }));

const 原始fetch = globalThis.fetch;
const 主 = "main-model";
const 备 = "backup-model";

function 回应(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}
const 正常 = { choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }] };
const 超时错 = () => Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });

let 请求: Record<string, unknown>[] = [];
function 打桩(处理: (模型: string, 第几个: number) => Response | Promise<Response>) {
  请求 = [];
  globalThis.fetch = (async (_u: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    请求.push(body);
    return 处理(String(body.model), 请求.length);
  }) as typeof fetch;
}

beforeEach(() => {
  vi.resetModules();
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_BASE_URL = "https://relay.example.com/v1";
  process.env.LLM_MODEL = 主;
  process.env.LLM_FALLBACK_MODEL = 备;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  globalThis.fetch = 原始fetch;
  delete process.env.LLM_API_KEY;
  delete process.env.LLM_FALLBACK_MODEL;
  vi.restoreAllMocks();
});

async function 问(opts: Record<string, unknown> = {}) {
  const { chatJSON } = await import("@/lib/llm");
  return chatJSON("x", opts);
}

describe("备用模型 LLM_FALLBACK_MODEL", () => {
  it("主模型 503 两次 → 下一次请求 body.model=备用，并返回备用的结果", async () => {
    打桩((m) => (m === 主 ? 回应({ error: { message: "bad gateway" } }, 503) : 回应(正常)));
    expect(await 问()).toEqual({ ok: true });
    expect(请求.map((b) => b.model)).toEqual([主, 主, 备]);
  });

  it("主模型超时 → 换备用再发", async () => {
    打桩((m) => {
      if (m === 主) throw 超时错();
      return 回应(正常);
    });
    expect(await 问()).toEqual({ ok: true });
    expect(请求.at(-1)?.model).toBe(备);
    expect(请求.slice(0, -1).every((b) => b.model === 主)).toBe(true);
  });

  it("429 → 换备用", async () => {
    打桩((m) => (m === 主 ? 回应({ error: { message: "rate limit" } }, 429) : 回应(正常)));
    expect(await 问()).toEqual({ ok: true });
    expect(请求.map((b) => b.model)).toEqual([主, 备]);
  });

  it("日志一行「换备用模型 <名>：<原因>」，不带内容", async () => {
    打桩((m) => (m === 主 ? 回应({ error: { message: "秘密内容" } }, 429) : 回应(正常)));
    await 问();
    const 行 = vi.mocked(console.warn).mock.calls.map((c) => String(c[0]));
    expect(行).toContain(`[llm] 换备用模型 ${备}：429`);
    expect(行.filter((x) => x.includes("换备用模型")).join("\n")).not.toContain("秘密内容");
  });

  it("400 参数错不换，原样报错", async () => {
    打桩(() => 回应({ error: { message: "bad param" } }, 400));
    await expect(问()).rejects.toThrow(/400/);
    expect(请求.every((b) => b.model === 主)).toBe(true);
  });

  it("坏 JSON 不换（只走原来的修复重试，不碰备用）", async () => {
    打桩(() => 回应({ choices: [{ message: { content: "不是 json" }, finish_reason: "stop" }] }));
    await expect(问()).rejects.toThrow();
    expect(请求.every((b) => b.model === 主)).toBe(true);
  });

  it("人点停（AbortError）不换", async () => {
    const 控制 = new AbortController();
    打桩(() => {
      控制.abort();
      throw Object.assign(new Error("aborted"), { name: "AbortError" });
    });
    await expect(问({ signal: 控制.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(请求.every((b) => b.model === 主)).toBe(true);
  });

  it("未设 LLM_FALLBACK_MODEL：503 两次后照旧报错，不换", async () => {
    delete process.env.LLM_FALLBACK_MODEL;
    打桩(() => 回应({ error: { message: "bad gateway" } }, 503));
    await expect(问()).rejects.toThrow(/503/);
    expect(请求.map((b) => b.model)).toEqual([主, 主]);
  });

  it("备用也失败：报主模型那次的原错误话术", async () => {
    打桩((m) => (m === 主 ? 回应({ error: { message: "bad gateway" } }, 503) : 回应({ error: { message: "backup down" } }, 500)));
    await expect(问()).rejects.toThrow(/503/);
    await expect(问()).rejects.not.toThrow(/backup down/);
    expect(请求.some((b) => b.model === 备)).toBe(true);
  });

  it("备用名与主模型相同：不重复发", async () => {
    process.env.LLM_FALLBACK_MODEL = 主;
    打桩(() => 回应({ error: { message: "slow down" } }, 429));
    await expect(问()).rejects.toThrow(/429/);
    expect(请求.length).toBe(1);
  });

  it("思考能力按模型分别记：主模型拒绝关思考后，备用仍会带 thinking 参数", async () => {
    // 先让主模型学到「不认 thinking」
    const { chatJSON } = await import("@/lib/llm");
    打桩((m, n) => {
      if (m === 主 && (请求[n - 1] as { thinking?: unknown }).thinking) return 回应({ error: { message: "该模型不支持关闭思考 thinking unsupported" } }, 400);
      if (m === 主) return 回应({ error: { message: "rate limit" } }, 429);
      return 回应(正常);
    });
    expect(await chatJSON("x", { thinking: false })).toEqual({ ok: true });
    const 备的 = 请求.filter((b) => b.model === 备);
    expect(备的.length).toBe(1);
    expect(备的[0].thinking).toEqual({ type: "disabled" });
  });
});
