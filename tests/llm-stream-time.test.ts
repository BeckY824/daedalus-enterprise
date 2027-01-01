/**
 * T-0891：流式回答的 20 秒只管「等到响应头」，之后按总超时算，另加「连续 25 秒没有新字就断」；人点停当场停。
 * 顺带：上游报错里回显的密钥先抹掉再截短，跨在截断处也不露半截。
 * fetch 打桩、钟表注入（假 setTimeout），不真等、不连真接口。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

vi.mock("@/lib/settings", () => ({ getSetting: async () => null, setSetting: async () => {} }));
vi.mock("@/lib/ai-call-log", () => ({
  读正文: (r: Response) => r.text(), 记输入字符: () => {}, 记调用失败: () => {}, 记结束原因: () => {}, 记流状态: () => {}, 记流中断: () => {}, 记调用: () => {}, 标已记: <E,>(e: E): E => e,
}));

const 秒 = 1000;
const 字 = (i: number) => `data: ${JSON.stringify({ choices: [{ delta: { content: `字${i} ` } }] })}\n\n`;
const 想 = `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: "想" } }] })}\n\n`;
const 完 = `data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;
/** [第几秒, 吐什么]；响应头在 头秒 才回，正文和真 fetch 一样跟着 signal 断 */
type 剧本 = [number, string][];
let 请求数 = 0;
function 桩(剧: 剧本, 头秒 = 0) {
  请求数 = 0;
  vi.stubGlobal("fetch", (_u: string, init: RequestInit) => new Promise<Response>((成, 败) => {
    请求数++;
    const 信号 = init.signal!;
    let 控: ReadableStreamDefaultController<Uint8Array> | undefined;
    信号.addEventListener("abort", () => { 败(信号.reason); try { 控?.error(信号.reason); } catch { /* 已读完 */ } });
    setTimeout(() => {
      成(new Response(new ReadableStream<Uint8Array>({ start(c) {
        控 = c;
        for (const [几秒, 文] of 剧) setTimeout(() => { if (!信号.aborted) c.enqueue(new TextEncoder().encode(文)); }, 几秒 * 秒);
      } }), { status: 200, headers: { "content-type": "text/event-stream" } }));
    }, 头秒 * 秒);
  }));
}
/** 问一次，把假钟拨到 拨几秒；回：结果、收到的字、到第几秒收场（没收场 = null） */
async function 问(拨几秒: number, opts: object = {}) {
  const { chatTextStream } = await import("@/lib/llm");
  // 调模型的登记口用到时才引这两份（T-1798）：先引好，免得假钟在真读文件的工夫里空走
  await Promise.all([import("@/lib/biz-core/view-as"), import("@/lib/enterprise/ai-balance")]);
  const 起 = Date.now();
  let 收 = "";
  let 收场: number | null = null;
  let 果 = "还没完";
  const p = chatTextStream([{ role: "user", content: "x" }], { maxTokens: 1800, timeoutMs: 120 * 秒, ...opts }, (t) => { 收 += t; })
    .then(() => { 果 = "写完"; }, (e: Error) => { 果 = `${e.name}:${e.message}`; })
    .then(() => { 收场 = Math.round((Date.now() - 起) / 秒); });
  for (let i = 0; i < 拨几秒 && 收场 === null; i++) await vi.advanceTimersByTimeAsync(秒);
  void p;
  return { 果, 段数: 收.trim() ? 收.trim().split(" ").length : 0, 收场 };
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("LLM_API_KEY", "test-key");
  vi.stubEnv("LLM_BASE_URL", "https://relay.example.com/v1");
  vi.stubEnv("LLM_MODEL", "main-model");
  vi.stubEnv("LLM_FALLBACK_MODEL", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("流式回答的时限", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"], now: 20_000 * 86_400_000 }); // 固定时钟，不用真实今天
    // AbortSignal.timeout 用的是引擎自己的钟，假钟拨不动：换成跟着假钟走的同一回事
    vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => {
      const c = new AbortController();
      setTimeout(() => c.abort(new DOMException("timeout", "TimeoutError")), ms);
      return c.signal;
    });
  });
  const 每秒一段 = (n: number): 剧本 => Array.from({ length: n }, (_, i): [number, string] => [i + 1, 字(i)]);

  it("响应头马上到、每秒吐一段共 26 段：写得完", async () => {
    桩([...每秒一段(26), [27, 完]]);
    expect(await 问(40)).toEqual({ 果: "写完", 段数: 26, 收场: 27 });
    expect(请求数).toBe(1);
  });

  it("响应头 20 秒不来：照旧重发，不等 25 秒也不等总超时", async () => {
    桩([[1, 字(0)], [2, 完]], 1000);
    await 问(21);
    expect(请求数).toBe(2);
  });

  it("写了 3 段后卡住：最后一段过 25 秒断，提示不变，不重发", async () => {
    桩(每秒一段(3));
    expect(await 问(100)).toEqual({ 果: "Error:回答写到一半断了（网络不稳），上面是已经写出来的部分，可以再问一次", 段数: 3, 收场: 28 });
    expect(请求数).toBe(1);
  });

  it("响应头到了后一个字没有，只有保活空行：25 秒断", async () => {
    桩(Array.from({ length: 60 }, (_, i): [number, string] => [i + 1, ": keep-alive\n\n"]));
    expect(await 问(100)).toEqual({ 果: "Error:回答还没开始就断了（网络不稳），再问一次试试", 段数: 0, 收场: 25 });
  });

  it("模型先想 40 秒再写：在想也算有动静，不断", async () => {
    桩([...Array.from({ length: 40 }, (_, i): [number, string] => [i + 1, 想]), [41, 字(0)], [42, 完]]);
    expect(await 问(60)).toEqual({ 果: "写完", 段数: 1, 收场: 42 });
  });

  it("一直有字但写不完：到总超时断；等响应头用掉的时间也算在里面", async () => {
    桩(每秒一段(300), 15);
    const r = await 问(200);
    expect(r.收场).toBe(120);
    expect(r.果).toContain("回答写到一半断了");
  });

  it("总超时比 25 秒短的（历史「为什么」20 秒）：照旧 20 秒断", async () => {
    桩(每秒一段(60));
    expect((await 问(60, { timeoutMs: 20 * 秒 })).收场).toBe(20);
  });

  it("写到第 22 秒人点停：当场停，按 AbortError 抛", async () => {
    桩(每秒一段(60));
    const 停 = new AbortController();
    setTimeout(() => 停.abort(), 22 * 秒);
    const r = await 问(60, { signal: 停.signal });
    expect(r.收场).toBe(22);
    expect(r.果).toMatch(/^AbortError:/);
  });
});

it("真的 fetch（本机假服务）：响应头到了后卡住，看门能把它断开", async () => {
  const { 流式时限 } = await import("@/lib/llm-stream");
  流式时限.无新字 = 200;
  const s = http.createServer((q, r) => { q.resume(); r.writeHead(200, { "content-type": "text/event-stream" }); r.write(字(0)); });
  await new Promise<void>((ok) => s.listen(0, "127.0.0.1", ok));
  vi.stubEnv("LLM_BASE_URL", `http://127.0.0.1:${(s.address() as AddressInfo).port}/v1`);
  const { chatTextStream } = await import("@/lib/llm");
  try {
    await expect(chatTextStream([{ role: "user", content: "x" }], { timeoutMs: 120 * 秒 }, () => {})).rejects.toThrow("回答写到一半断了");
  } finally { s.closeAllConnections(); s.close(); }
}, 10_000);

describe("上游报错里回显的密钥跨在截断处：先抹再截", () => {
  const key = "FAKEKEY-abcdefghijklmnopqrstuvwxyz";
  it("测试连接（截 300 字）", async () => {
    const { testLlm } = await import("@/lib/llm");
    vi.stubGlobal("fetch", async () => new Response("x".repeat(280) + key, { status: 401 }));
    const r = await testLlm({ apiKey: key, baseUrl: "https://relay.example.com/v1", model: "main-model" });
    expect(r.ok).toBe(false);
    expect(JSON.stringify(r)).not.toContain("FAKEKEY");
  });
  it("背调搜索（截 300 字）", async () => {
    const { claude搜索 } = await import("@/lib/research/providers");
    vi.stubGlobal("fetch", async () => new Response("x".repeat(280) + key, { status: 401 }));
    const 服务 = claude搜索({ baseUrl: "https://relay.example.com/v1", apiKey: key } as Parameters<typeof claude搜索>[0]);
    const 错 = await 服务.search("某公司", {}).then(() => "", (e: Error) => e.message);
    expect(错).toContain("搜索上游返回 401");
    expect(错).not.toContain("FAKEKEY");
  });
});
