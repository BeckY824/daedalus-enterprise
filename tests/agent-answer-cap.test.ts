/**
 * 首页 X³ 长回答写到一半断（T-0891 实操带出）：思考和正文共用 max_tokens，1800 常被思考占掉大半。
 * 钉三件事：约 1500 字写得完；真写满时留住正文、说实话；没声明「写满也要」的调用和 JSON 调用写满仍算失败。
 * fetch 打桩，走真的 llm.ts 和 run.ts。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/settings", async (原) => ({ ...(await 原<object>()), getSetting: async () => null }));

const 写满句 = "回答太长，先写到这里，可以让我接着写";
const 网络句 = "网络不稳";
/** 回答那一趟：思考用掉多少 token、正文多少字（1 字按 0.7 token，真模型量到的约 0.68） */
let 剧 = { 思考: 0, 字数: 0, 断网: false, 事件流: true };
let 回答预算: number[] = [];

function 桩() {
  vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
    const 体 = JSON.parse(String(init.body)) as { stream?: boolean; max_tokens: number };
    if (!体.stream) return Response.json({ choices: [{ message: { content: "可以回答了" }, finish_reason: "stop" }] });
    回答预算.push(体.max_tokens);
    const 能写 = Math.max(0, Math.floor((体.max_tokens - 剧.思考) / 0.7));
    const 写 = "写".repeat(Math.min(剧.字数, 能写));
    const 因 = 能写 < 剧.字数 ? "length" : "stop";
    const usage = { prompt_tokens: 10, completion_tokens: Math.min(体.max_tokens, 剧.思考 + Math.ceil(剧.字数 * 0.7)) };
    if (!剧.事件流) return Response.json({ choices: [{ message: { content: 写 }, finish_reason: 因 }], usage });
    const 行 = (o: object) => `data: ${JSON.stringify(o)}\n\n`;
    const 文 = 行({ choices: [{ delta: { reasoning_content: "想" } }] }) + (写 ? 行({ choices: [{ delta: { content: 写 } }] }) : "") +
      (剧.断网 ? "" : 行({ choices: [{ delta: {}, finish_reason: 因 }], usage }) + "data: [DONE]\n\n");
    return new Response(文, { headers: { "content-type": "text/event-stream" } });
  });
}
async function 问() {
  const { runAgent } = await import("@/lib/agent/run");
  let 屏 = "";
  const r = await runAgent(
    { question: "写一段跟进方法说明", user: { id: "u1", name: "测试甲" }, b: { customer: "客户", brief: "", 术语: {} } as never },
    { onToken: (t) => { 屏 += t; }, onReset: () => { 屏 = ""; } },
  );
  return { 文: r.text, 屏 };
}
const 流式问 = async (opts: object = {}) => {
  const { chatTextStream } = await import("@/lib/llm");
  return chatTextStream([{ role: "user", content: "x" }], { maxTokens: 600, ...opts }, () => {});
};

beforeEach(() => {
  剧 = { 思考: 0, 字数: 0, 断网: false, 事件流: true };
  回答预算 = [];
  vi.stubEnv("LLM_API_KEY", "test-key");
  vi.stubEnv("LLM_BASE_URL", "https://relay.example.com/v1");
  vi.stubEnv("LLM_MODEL", "main-model");
  vi.stubEnv("LLM_FALLBACK_MODEL", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  桩();
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("首页问答的长回答", () => {
  it("思考用掉 1838（真模型量到的最多一次），1500 字照样写完，不带写满那句", async () => {
    剧 = { ...剧, 思考: 1838, 字数: 1500 };
    const r = await 问();
    expect(r.文).toBe("写".repeat(1500));
    expect(r.屏).toBe(r.文);
    expect(回答预算).toHaveLength(1);
  });

  it("真写满上限：正文留着，末尾说实话，不说网络不稳；屏上和存下来的一致", async () => {
    剧 = { ...剧, 思考: 1000, 字数: 50_000 };
    const r = await 问();
    expect(r.文).toMatch(/^写{1000,}\n\n/);
    expect(r.文).toContain(写满句);
    expect(r.文).not.toContain(网络句);
    expect(r.屏).toBe(r.文);
  });

  it("额度全被思考用掉、一个字没写：按失败，不说网络不稳，也不说回答太长", async () => {
    剧 = { ...剧, 思考: 99_999, 字数: 1500 };
    const e = await 问().then(() => null, (x: Error) => x);
    expect(e?.message).toContain("还没写出回答");
    expect(e?.message).not.toContain(网络句);
  });

  it("真断网：提示不变", async () => {
    剧 = { ...剧, 字数: 100, 断网: true };
    await expect(问()).rejects.toThrow("回答写到一半断了（网络不稳），上面是已经写出来的部分，可以再问一次");
  });
});

describe("别的调用写满仍按失败", () => {
  it.each([true, false])("chatTextStream 没声明写满也要（事件流 = %s）：抛 被截断，不说网络不稳", async (事件流) => {
    剧 = { ...剧, 字数: 5000, 事件流 };
    const { 是被截断 } = await import("@/lib/llm");
    const e = await 流式问().then(() => null, (x: Error) => x);
    expect(是被截断(e)).toBe(true);
    expect(e?.message).not.toContain(网络句);
  });

  it("chatJSON 写满：就算半截恰好能解析也不算成功", async () => {
    vi.stubGlobal("fetch", async () => Response.json({ choices: [{ message: { content: '{"a":1}' }, finish_reason: "length" }] }));
    const { chatJSON } = await import("@/lib/llm");
    await expect(chatJSON("x")).rejects.toMatchObject({ 被截断: true });
  });
});

describe("「接着写」接得上", () => {
  it("写满的那轮上文留末尾，别的照旧留开头，都不超过上限", async () => {
    const { 收上文答, 写满话 } = await import("@/lib/agent/answer-cap");
    const 长 = "头" + "中".repeat(2000) + "尾";
    const 满 = 收上文答(`${长}\n\n${写满话}`, 600);
    expect(满).toContain(`尾\n\n${写满话}`);
    expect(满).not.toContain("头");
    expect(满.length).toBeLessThanOrEqual(600);
    expect(收上文答(长, 600)).toBe(长.slice(0, 600));
    expect(收上文答(`短\n\n${写满话}`, 600)).toBe(`短\n\n${写满话}`);
  });
});
