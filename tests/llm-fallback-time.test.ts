/**
 * T-0869：① 测试连接只测填的主模型，坏了如实报，不拿备用顶；② 主模型超时后给备用的时间按输出长度给够，整次仍有上限。
 * fetch 打桩；时钟注入：主模型「一直不回」= 把假时钟拨过这一趟的时限再抛超时，不真等。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/settings", () => ({ getSetting: async () => null, setSetting: async () => {} }));
vi.mock("@/lib/ai-call-log", () => ({
  读正文: (r: Response) => r.text(), 记输入字符: () => {}, 记调用失败: () => {}, 记结束原因: () => {}, 记流状态: () => {}, 记流中断: () => {}, 记调用: () => {}, 标已记: <E,>(e: E): E => e,
}));

const 主 = "main-model";
const 备 = "backup-model";
const 正常 = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }] }), { status: 200, headers: { "content-type": "application/json" } });
const 坏 = (status: number) => new Response(JSON.stringify({ error: { message: "上游坏了" } }), { status });
type 趟 = { 模型: string; 给: number };
let 趟们: 趟[] = [];
let 起 = 0;
const 用了 = () => Date.now() - 起;
/** 每个模型怎么表现：不回 = 用满这一趟的时限再超时 */
function 桩(表: (m: string) => "不回" | "好" | "压线才好" | number) {
  趟们 = [];
  let 刚给 = 0;
  vi.spyOn(AbortSignal, "timeout").mockImplementation((ms: number) => { 刚给 = ms; return new AbortController().signal; });
  vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
    const 模型 = String(JSON.parse(String(init.body)).model);
    趟们.push({ 模型, 给: 刚给 });
    const r = 表(模型);
    if (r === "好") return 正常();
    if (typeof r === "number") return 坏(r);
    if (r === "压线才好") { vi.setSystemTime(Date.now() + 刚给 - 1); return 正常(); }
    vi.setSystemTime(Date.now() + 刚给);
    throw Object.assign(new Error("timeout"), { name: "TimeoutError" });
  });
}
const cfg = { apiKey: "FAKE-KEY", baseUrl: "https://relay.example.com/v1", model: 主 };

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers({ toFake: ["Date"] });
  起 = 20_000 * 86_400_000; // 固定时钟，不用真实今天
  vi.setSystemTime(起);
  vi.stubEnv("LLM_API_KEY", "test-key");
  vi.stubEnv("LLM_BASE_URL", cfg.baseUrl);
  vi.stubEnv("LLM_MODEL", 主);
  vi.stubEnv("LLM_FALLBACK_MODEL", 备);
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("测试连接：主模型坏了就说主模型坏", () => {
  it.each([["503", 503], ["429", 429], ["一直不回", "不回"]] as const)("主模型 %s、备用是好的：报失败、点名主模型，不碰备用", async (_n, 表现) => {
    const { testLlm } = await import("@/lib/llm");
    桩((m) => (m === 主 ? 表现 : "好"));
    const r = await testLlm(cfg);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain(主);
    expect(趟们.map((x) => x.模型)).not.toContain(备);
  });
  it("主模型好的：照报正常", async () => {
    const { testLlm } = await import("@/lib/llm");
    桩(() => "好");
    expect((await testLlm(cfg)).ok).toBe(true);
  });
  it("没设备用：报错一字不变（不加主模型那句）", async () => {
    vi.stubEnv("LLM_FALLBACK_MODEL", "");
    const { testLlm } = await import("@/lib/llm");
    桩(() => "不回");
    expect(await testLlm(cfg)).toEqual({ ok: false, error: "20 秒内没有响应：检查接口地址是否可达" });
  });
});

describe("主模型超时后给备用多久（调用方真实参数）", () => {
  // [哪个调用方, 参数, 备用至少给多久, 整次最多多久（主、备都不回）]
  it.each([
    ["唤醒 / 邀约（默认 60 秒、4000）", {}, 45_000, 90_000],
    ["解析 / 简报（120 秒、4000）", { timeoutMs: 120_000 }, 75_000, 120_000],
    ["导入认列 / 清洗（90 秒、4000）", { timeoutMs: 90_000, maxTokens: 4000 }, 45_000, 90_000],
    ["粘贴整理（120 秒、8000）", { timeoutMs: 120_000, maxTokens: 8000 }, 90_000, 210_000],
    ["录音整理重试（180 秒、8000）", { timeoutMs: 180_000, maxTokens: 8000 }, 90_000, 270_000],
    ["飞书总结（40 秒、1800；外层再总结 60 秒、取我方 3 秒）", { timeoutMs: 40_000, maxTokens: 1800 }, 15_000, 45_000],
  ])("%s", async (_n, opts, 至少, 最多) => {
    const { chatJSON } = await import("@/lib/llm");
    桩((m) => (m === 主 ? "不回" : "好"));
    expect(await chatJSON("x", opts)).toEqual({ ok: true });
    expect(趟们.at(-1)!.模型).toBe(备);
    expect(趟们.at(-1)!.给, `备用给了 ${趟们.at(-1)!.给}，至少要 ${至少}`).toBeGreaterThanOrEqual(至少);
    起 = Date.now();
    桩(() => "不回");
    await expect(chatJSON("x", opts)).rejects.toThrow("超时");
    expect(用了(), `整次用了 ${用了()}，上限 ${最多}`).toBeLessThanOrEqual(最多);
    expect(用了()).toBeLessThan(300_000); // 反代 300 秒
  });

  it("长输出主模型 5xx 拖到很晚才回：备用一样按长度给够", async () => {
    const { chatJSON } = await import("@/lib/llm");
    桩((m) => { if (m !== 主) return "好"; vi.setSystemTime(Date.now() + 58_000); return 503; });
    await chatJSON("x", { timeoutMs: 120_000, maxTokens: 8000 });
    expect(趟们.at(-1)).toEqual({ 模型: 备, 给: 90_000 });
  });

  it("没设备用：等多久和原来一样，不放长", async () => {
    vi.stubEnv("LLM_FALLBACK_MODEL", "");
    const { chatJSON } = await import("@/lib/llm");
    桩(() => "不回");
    await expect(chatJSON("x", {})).rejects.toThrow("超时");
    expect(趟们.map((x) => x.给)).toEqual([45_000, 15_000]);
  });

  it("粘贴分批（带总截止）：第一批靠备用压线写完，第二批主备都不回，整个请求仍在反代 300 秒内结束", async () => {
    const { chatJSON } = await import("@/lib/llm");
    const { 分批截止 } = await import("@/lib/llm-fallback");
    const opts = { timeoutMs: 120_000, maxTokens: 8000, ...分批截止() };
    桩((m) => (m === 主 ? "不回" : "压线才好"));
    expect(await chatJSON("第一批", opts)).toEqual({ ok: true });
    expect(趟们.at(-1)).toEqual({ 模型: 备, 给: 90_000 });
    桩(() => "不回");
    await expect(chatJSON("第二批", opts)).rejects.toThrow("超时");
    expect(用了()).toBeLessThanOrEqual(285_000);
  });

  it("没设备用：分批也有同一个总截止（T-0894）", async () => {
    vi.stubEnv("LLM_FALLBACK_MODEL", "");
    const { 分批截止 } = await import("@/lib/llm-fallback");
    expect(分批截止()).toEqual({ 总截止: Date.now() + 285_000 });
  });
});
