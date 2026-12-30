/**
 * T-0705 备用模型：主模型超时 / 5xx 重发仍失败 / 429 时，若设了 LLM_FALLBACK_MODEL，换备用模型再发一次。
 * 4xx 参数错、人点停不换；不设变量行为不变；备用也失败时报主模型那次的原错误话术。
 * fetch 打桩，不连真接口。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/settings", () => ({ getSetting: async () => null, setSetting: async () => {} }));
// 记账处：只看「记调用」收到的模型名（明细里写的是哪个模型）
const 记账 = vi.hoisted(() => ({ 模型: [] as string[] }));
vi.mock("@/lib/ai-call-log", () => ({
  记输入字符: () => {},
  // T-0651 新增的导出：llm.ts 会调，这里全是空替身（失败记行不是本用例要看的）
  读正文: (r: Response) => r.text(),
  记调用失败: () => {},
  记结束原因: () => {},
  记流状态: () => {},
  记流中断: () => {},
  标已记: <E,>(e: E): E => e,
  记调用: (_res: unknown, _usage: unknown, _字符: number, 模型: string) => { 记账.模型.push(模型); },
}));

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
  记账.模型.length = 0;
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
    await expect(问()).rejects.toThrow("AI 服务暂时不可用");
    expect(请求.map((b) => b.model)).toEqual([主, 主]);
  });

  it("备用也失败：报主模型那次的原错误话术", async () => {
    打桩((m) => (m === 主 ? 回应({ error: { message: "bad gateway" } }, 503) : 回应({ error: { message: "backup down" } }, 500)));
    await expect(问()).rejects.toThrow("AI 服务暂时不可用");
    await expect(问()).rejects.not.toThrow(/backup down/);
    expect(请求.some((b) => b.model === 备)).toBe(true);
  });

  it("备用名与主模型相同：不重复发", async () => {
    process.env.LLM_FALLBACK_MODEL = 主;
    打桩(() => 回应({ error: { message: "slow down" } }, 429));
    await expect(问()).rejects.toThrow("问得太快了");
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

  it("T-0705 审修：换备用后思考预算和明细都记在备用头上，主模型不被多加 2500", async () => {
    const 思考回包 = { choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }], usage: { completion_tokens_details: { reasoning_tokens: 80 } } };
    let 主限流 = true;
    打桩((m) => (m === 主 ? (主限流 ? 回应({ error: { message: "rate limit" } }, 429) : 回应(正常)) : 回应(思考回包)));
    const { chatJSON } = await import("@/lib/llm");
    // 1) 主 429 → 备用回包带思维链
    expect(await chatJSON("x", { maxTokens: 1000 })).toEqual({ ok: true });
    expect(记账.模型).toEqual([备]);
    // 2) 主恢复：预算就是传入的 1000，不该被加 2500（思考的是备用，不是主）
    主限流 = false;
    await chatJSON("x", { maxTokens: 1000 });
    expect(请求.at(-1)?.model).toBe(主);
    expect(请求.at(-1)?.max_tokens).toBe(1000);
    expect(记账.模型.at(-1)).toBe(主);
    // 3) 主再限流 → 备用请求带 +2500（它自己记过会思考）
    主限流 = true;
    await chatJSON("x", { maxTokens: 1000 });
    expect(请求.at(-1)?.model).toBe(备);
    expect(请求.at(-1)?.max_tokens).toBe(3500);
  });

  it("T-0705 审修：chatTools / chatTextStream 换备用后用量明细写备用模型名", async () => {
    打桩((m) => (m === 主 ? 回应({ error: { message: "rate limit" } }, 429) : 回应({ choices: [{ message: { content: "好的" }, finish_reason: "stop" }] })));
    const { chatTools, chatTextStream } = await import("@/lib/llm");
    await chatTools([{ role: "user", content: "x" }], [{ type: "function", function: { name: "t", description: "d", parameters: {} } }], {});
    expect(记账.模型).toEqual([备]);
    await chatTextStream([{ role: "user", content: "x" }], {}, () => {});
    expect(记账.模型).toEqual([备, 备]);
  });
});

describe("T-0705 审修：总等待不翻倍", () => {
  // 时间走假钟：定时器一个接一个拨到请求结束，量的是假钟走了多少，机器忙不忙不影响
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    // AbortSignal.timeout 是原生计时，假钟管不到，换成走假钟的
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms) => {
      const c = new AbortController();
      setTimeout(() => c.abort(new DOMException("The operation was aborted due to timeout", "TimeoutError")), ms);
      return c.signal;
    });
  });
  afterEach(() => { vi.useRealTimers(); });

  /** 拨到这次请求有结果为止，返回结果和假钟走过的毫秒 */
  async function 走到完<T>(起一次: () => Promise<T>) {
    let 完 = false;
    const t0 = Date.now();
    const p = 起一次().finally(() => { 完 = true; });
    p.catch(() => {});
    while (!完) await vi.advanceTimersToNextTimerAsync();
    return { p, 用时: Date.now() - t0 };
  }

  /** 一个只认 signal 的 fetch：模型 → 多久后回（null = 一直不回，等超时） */
  function 慢桩(延: (模型: string) => number | null | "429") {
    请求 = [];
    globalThis.fetch = (async (_u: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      请求.push(body);
      const d = 延(String(body.model));
      const sig = init.signal as AbortSignal;
      return new Promise<Response>((ok, bad) => {
        const 断 = () => bad(sig.reason);
        if (sig.aborted) return 断();
        sig.addEventListener("abort", 断, { once: true });
        if (d === null) return;
        const ms = d === "429" ? 400 : d;
        setTimeout(() => { sig.removeEventListener("abort", 断); ok(d === "429" ? 回应({ error: { message: "rate limit" } }, 429) : 回应(正常)); }, ms);
      });
    }) as typeof fetch;
  }

  it("主模型一直超时：整次在约一份总超时内结束（备用拿的是「还剩」，不是整份）", async () => {
    const { 首字等待毫秒, 重发时限 } = await import("@/lib/llm");
    首字等待毫秒.短输出 = 300;
    重发时限.保底 = 20;
    慢桩((m) => (m === 主 ? null : 250));
    const { p, 用时 } = await 走到完(() => 问({ timeoutMs: 1000, maxTokens: 1500 }));
    expect(await p).toEqual({ ok: true });
    expect(请求.at(-1)?.model).toBe(备);
    expect(用时).toBeLessThan(1100); // 原来 主 1000（用满）+ 备 250 ≈ 1250
  });

  it("主 429 慢回：备用只拿剩下的时间，备用也不回就在总超时附近结束", async () => {
    const { 重发时限 } = await import("@/lib/llm");
    重发时限.保底 = 20;
    慢桩((m) => (m === 主 ? "429" : null));
    const { p, 用时 } = await 走到完(() => 问({ timeoutMs: 1000, maxTokens: 1500 }));
    await expect(p).rejects.toThrow();
    expect(用时).toBeLessThan(1150); // 原来 400 + 1000 = 1400
  });
});
