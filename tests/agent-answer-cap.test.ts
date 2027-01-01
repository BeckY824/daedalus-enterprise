/**
 * 首页 X³ 长回答写到一半断（T-0891 实操带出）：思考和正文共用 max_tokens，1800 常被思考占掉大半。
 * 钉：约 1500 字写得完；真写满时留住正文、说实话（连接没收干净也一样）；没声明「写满也要」的调用和 JSON 调用写满仍算失败；
 * 实际发出的 max_tokens 不超过 8000，上游嫌大就降回 1800 再试一次（T-0904）。
 * fetch 打桩，走真的 llm.ts 和 run.ts。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("@/lib/settings", async (原) => ({ ...(await 原<object>()), getSetting: async () => null }));

const 记了 = vi.hoisted(() => ({ 用量: 0, 明细: 0, 失败: 0 }));
vi.mock("@/lib/enterprise/credit-meter-ctx", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/credit-meter-ctx")>();
  return { ...m, 记模型用量: (...a: Parameters<typeof m.记模型用量>) => { 记了.用量++; return m.记模型用量(...a); } };
});
vi.mock("@/lib/ai-call-log", async (原) => {
  const m = await 原<typeof import("@/lib/ai-call-log")>();
  return { ...m, 记调用: (...a: Parameters<typeof m.记调用>) => { 记了.明细++; return m.记调用(...a); }, 记调用失败: (...a: Parameters<typeof m.记调用失败>) => { 记了.失败++; return m.记调用失败(...a); } };
});

const 写满句 = "回答太长，先写到这里，可以让我接着写";
const 网络句 = "网络不稳";
/** 回答那一趟：思考用掉多少 token、正文多少字（1 字按 0.7 token，真模型量到的约 0.68） */
let 剧 = { 思考: 0, 字数: 0, 断网: false, 事件流: true };
let 回答预算: number[] = [];
/** 决策那一步（没查数）写的话；发给正式回答的整段对话 */
let 决策话 = "可以回答了", 回答时对话 = "", 决策调: string[] = [];

function 桩() {
  vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
    const 体 = JSON.parse(String(init.body)) as { stream?: boolean; max_tokens: number };
    if (!体.stream) {
      const 调 = 决策调.shift();
      return Response.json({ choices: [{ message: { content: 决策话, ...(调 ? { tool_calls: [{ id: "c1", type: "function", function: { name: 调, arguments: "{}" } }] } : {}) }, finish_reason: "stop" }] });
    }
    回答预算.push(体.max_tokens);
    回答时对话 = String(init.body);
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
async function 问(补: { question?: string; history?: { q: string; a: string; 断?: true; 已完?: true }[] } = {}) {
  const { runAgent } = await import("@/lib/agent/run");
  let 屏 = "";
  const r = await runAgent(
    { question: "写一段跟进方法说明", user: { id: "u1", name: "测试甲" }, b: { customer: "客户", brief: "", 术语: {} } as never, ...补 },
    { onToken: (t) => { 屏 += t; }, onReset: () => { 屏 = ""; } },
  );
  return { 文: r.text, 屏 };
}
const 流式问 = async (opts: object = {}) => {
  const { chatTextStream } = await import("@/lib/llm");
  return chatTextStream([{ role: "user", content: "x" }], { maxTokens: 600, ...opts }, () => {});
};

beforeEach(async () => {
  Object.assign(记了, { 用量: 0, 明细: 0, 失败: 0 });
  (await import("@/lib/llm")).重置模型探测();
  剧 = { 思考: 0, 字数: 0, 断网: false, 事件流: true };
  回答预算 = []; 决策话 = "可以回答了"; 回答时对话 = ""; 决策调 = [];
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

/** 写了些字、收到（或没收到）写满，然后连接按 收尾 的样子坏掉 */
function 坏收尾桩(收尾: "报错" | "挂着", 因: string | null, 正文 = "写了一半") {
  vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
    if (!(JSON.parse(String(init.body)) as { stream?: boolean }).stream) return Response.json({ choices: [{ message: { content: "可以回答了" }, finish_reason: "stop" }] });
    const 行 = (o: object) => new TextEncoder().encode(`data: ${JSON.stringify(o)}\n\n`);
    let 第 = 0;
    return new Response(new ReadableStream<Uint8Array>({
      start(c) { init.signal!.addEventListener("abort", () => { try { c.error(init.signal!.reason); } catch { /* 已收掉 */ } }); },
      pull(c) {
        第++;
        if (第 === 1) c.enqueue(行({ choices: [{ delta: 正文 ? { content: 正文 } : { reasoning_content: "想" } }] }));
        else if (第 === 2 && 因) c.enqueue(行({ choices: [{ delta: {}, finish_reason: 因 }] }));
        else if (收尾 === "报错") c.error(new TypeError("terminated"));
      },
    }), { headers: { "content-type": "text/event-stream" } });
  });
}

describe("已经收到写满、连接没收干净", () => {
  beforeEach(async () => {
    const { 流式时限 } = await import("@/lib/llm-stream");
    const 原 = 流式时限.无新字;
    流式时限.无新字 = 60;
    return () => { 流式时限.无新字 = 原; };
  });

  it.each(["报错", "挂着"] as const)("%s：按写满收尾，正文留下、屏上和返回的一致，只记一次账", async (收尾) => {
    坏收尾桩(收尾, "length");
    const r = await 问();
    expect(r.文).toBe(`写了一半\n\n${写满句}。`);
    expect(r.屏).toBe(r.文);
    记了.用量 = 记了.明细 = 0;
    const 写满了 = vi.fn();
    expect(await 流式问({ 写满了 })).toBe("写了一半");
    expect(写满了).toHaveBeenCalledTimes(1);
    expect(记了).toMatchObject({ 用量: 1, 明细: 1 });
  });

  it("一个字没写就写满、又断了：说想得太久，不说网络不稳", async () => {
    坏收尾桩("报错", "length", "");
    await expect(问()).rejects.toThrow("还没写出回答");
  });

  it.each(["报错", "挂着"] as const)("没收到写满就%s：真断网的提示一字不变", async (收尾) => {
    坏收尾桩(收尾, null);
    await expect(流式问({ 写满了: () => {} })).rejects.toThrow("回答写到一半断了（网络不稳），上面是已经写出来的部分，可以再问一次");
  });

  it("收到写满后人点了停：仍是停止，不当写满", async () => {
    坏收尾桩("挂着", "length");
    const 停 = new AbortController();
    const 写满了 = vi.fn();
    const { chatTextStream } = await import("@/lib/llm");
    const p = chatTextStream([{ role: "user", content: "x" }], { maxTokens: 600, signal: 停.signal, 写满了 }, () => { setTimeout(() => 停.abort(), 10); });
    await expect(p).rejects.toMatchObject({ name: "AbortError" });
    expect(写满了).not.toHaveBeenCalled();
  });
});

describe("实际发出的 max_tokens", () => {
  /** 先让这个模型被记成「会思考」，之后每次都会多加 2500 */
  const 见过思考 = async () => {
    const 原 = globalThis.fetch;
    vi.stubGlobal("fetch", async () => Response.json({ choices: [{ message: { content: "{}" }, finish_reason: "stop" }], usage: { completion_tokens_details: { reasoning_tokens: 9 } } }));
    const { chatJSON } = await import("@/lib/llm");
    await chatJSON("x");
    vi.stubGlobal("fetch", 原);
  };
  /** 回答那一趟超过 顶 就按 文 报 状态；别的照原桩 */
  const 嫌大 = (顶: number, 文: string, 状态 = 400) => {
    const 原 = globalThis.fetch;
    const 编号: (string | undefined)[] = [];
    vi.stubGlobal("fetch", async (u: string, init: RequestInit) => {
      const 体 = JSON.parse(String(init.body)) as { stream?: boolean; max_tokens: number };
      if (体.stream) 编号.push((init.headers as Record<string, string>)["X-Question-Id"]);
      if (体.stream && 体.max_tokens > 顶) { 回答预算.push(体.max_tokens); return new Response(文, { status: 状态 }); }
      return 原(u, init);
    });
    return 编号;
  };

  it("见过思考的模型叠加补偿后封顶 8000；没声明封顶的调用照旧加 2500", async () => {
    剧 = { ...剧, 字数: 10 };
    await 见过思考();
    await 问();
    expect(回答预算).toEqual([8000]);
    await 流式问({ maxTokens: 6000 });
    expect(回答预算).toEqual([8000, 8500]);
  });

  it.each([
    '{"error":{"message":"max_tokens is too large: 6000. This model supports at most 4096 completion tokens"}}',
    '{"error":{"message":"Invalid max_tokens value, the valid range of max_tokens is [1, 4096]"}}',
    '{"error":{"message":"max_tokens: 6000 > 4096, which is the maximum allowed number of output tokens"}}',
    '{"error":{"message":"max_tokens 不能超过 4096"}}',
  ])("上游嫌大 %s：降回 1800 再试一次就答出来，同一个问题编号、只记一次账", async (文) => {
    剧 = { ...剧, 字数: 100 };
    const 编号 = 嫌大(4096, 文);
    const r = await 问();
    expect(r.文).toBe("写".repeat(100));
    expect(回答预算).toEqual([6000, 1800]);
    expect(编号[0]).toBeTruthy();
    expect(编号[1]).toBe(编号[0]);
    expect(记了.失败).toBe(0);
  });

  it("降了还嫌大：报错，不再试", async () => {
    嫌大(1000, "max_tokens is too large");
    await expect(问()).rejects.toThrow("接口返回 400");
    expect(回答预算).toEqual([6000, 1800]);
  });

  it.each([
    [400, "This model's maximum context length is 4096 tokens. However, you requested 9000 tokens"],
    [400, "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead."],
    [400, "max_tokens must be greater than 0"],
    [400, "content policy violation"],
    [422, "max_tokens is too large"],
  ])("别的报错（%s %s）照旧直接报，不重试", async (状态, 文) => {
    嫌大(0, 文, 状态);
    await expect(问()).rejects.toThrow(`接口返回 ${状态}`);
    expect(回答预算).toEqual([6000]);
  });

  it("没声明封顶的调用被嫌大：照旧直接报", async () => {
    嫌大(0, "max_tokens is too large");
    await expect(流式问()).rejects.toThrow("接口返回 400");
    expect(回答预算).toEqual([600]);
  });
});

describe("「接着写」接得上", () => {
  const 长 = "开头结论不含公海" + "中".repeat(2000) + "断在这";

  it("写满的那轮留开头和末尾，去掉提示句，不超过上限", async () => {
    const { 收上文答, 写满话 } = await import("@/lib/agent/answer-cap");
    const 满 = 收上文答(`${长}\n\n${写满话}`, 600);
    expect(满).toBe(`${长.slice(0, 200)}…${长.slice(-399)}`);
    expect(满).toHaveLength(600);
    expect(收上文答(`短\n\n${写满话}`, 600)).toBe("短");
  });

  it("写满句后面又补了别的提示句：照样认得出，那句留着", async () => {
    const { 收上文答, 写满话 } = await import("@/lib/agent/answer-cap");
    const { 没认出话 } = await import("@/lib/agent/direct-write");
    const 满 = 收上文答(`${长}\n\n${写满话}\n\n${没认出话}`, 600);
    expect(满.startsWith("开头结论不含公海")).toBe(true);
    expect(满.endsWith(`断在这\n\n${没认出话}`)).toBe(true);
    expect(满).not.toContain(写满话);
    expect(满.length).toBeLessThanOrEqual(600);
  });

  it("没写满的轮次一字不变：留开头", async () => {
    const { 收上文答, 写满话 } = await import("@/lib/agent/answer-cap");
    expect(收上文答(长, 600)).toBe(长.slice(0, 600));
    expect(收上文答("短", 600)).toBe("短");
    const 正文里提到 = `系统会说「${写满话}」这句。${长}`;
    expect(收上文答(正文里提到, 600)).toBe(正文里提到.slice(0, 600));
  });
});

describe("让接着写时把断掉的那一答给全（实操：第四块断在表格里，模型只看到头尾，答「四块都写完了」）", () => {
  const 正文 = "第一块" + "中".repeat(9000) + "第四块断在这";
  const 要求 = "写四块讲义，" + "要".repeat(400);

  it("断掉的一答给全文并标断，程序补的话去掉，最早那句要求也给全", async () => {
    const { 收上文们, 写满话 } = await import("@/lib/agent/answer-cap");
    const { 别线公海没算句 } = await import("@/lib/agent/pool-line-note");
    const 满 = `${正文}\n\n${别线公海没算句}\n\n${写满话}`;
    expect(收上文们([{ q: 要求, a: 满 }], "接着写", 200, 600)).toEqual([{ q: 要求, a: 正文, 断: true }]);
    // 第二次接着写：一路找回最早那句要求
    const 两轮 = 收上文们([{ q: 要求, a: 满 }, { q: "接着写", a: `又一段${正文}\n\n${写满话}` }], "继续写", 200, 600);
    expect(两轮[0].q).toBe(要求);
    expect(两轮[0].a.length).toBeLessThanOrEqual(600);
    expect(两轮[1]).toEqual({ q: "接着写", a: `又一段${正文}`, 断: true });
  });

  it("超过一万二照样封顶；这次不是让接着写：和原来一样截", async () => {
    const { 收上文们, 收上文答, 写满话, 接写上限 } = await import("@/lib/agent/answer-cap");
    const 巨 = `${"长".repeat(50_000)}断\n\n${写满话}`;
    const 封 = 收上文们([{ q: 要求, a: 巨 }], "接着写", 200, 600)[0];
    expect(封.a).toHaveLength(接写上限.答);
    expect(封.a.endsWith("断")).toBe(true);
    const 满 = `${正文}\n\n${写满话}`;
    expect(收上文们([{ q: 要求, a: 满 }], "公海现在多少位", 200, 600)).toEqual([{ q: 要求.slice(0, 200), a: 收上文答(满, 600) }]);
    // 写完的长稿、人还说接着写：带全并标已完（实操：只带开头，模型从第四节起重写了一遍）；短答、别的问句照旧
    expect(收上文们([{ q: 要求, a: 正文 }], "接着写", 200, 600)).toEqual([{ q: 要求.slice(0, 200), a: 正文, 已完: true }]);
    expect(收上文们([{ q: 要求, a: 正文 }], "公海现在多少位", 200, 600)).toEqual([{ q: 要求.slice(0, 200), a: 正文.slice(0, 600) }]);
    expect(收上文们([{ q: "写一句", a: "好" }], "接着写", 200, 600)).toEqual([{ q: "写一句", a: "好" }]);
    expect(收上文们([], "接着写", 200, 600)).toEqual([]);
  });

  it("程序补在末尾的几种固定句，不管叠几句都去掉", async () => {
    const { 收上文们, 写满话 } = await import("@/lib/agent/answer-cap");
    const { 补筛选句, 补别线句 } = await import("@/lib/agent/pool-line-note");
    const { 补本人句, 只算本人句 } = await import("@/lib/agent/follow-mine");
    const { 补范围注, AI仅限范围话 } = await import("@/lib/enterprise/coach-scope");
    const 收 = (文: string) => 收上文们([{ q: 要求, a: `${文}\n\n${写满话}` }], "接着写", 200, 600)[0].a;
    const 叠 = 补范围注(补别线句(补筛选句(补本人句(正文, { 跟进算的是谁: new Set([只算本人句]) } as never), ["地区"]), true), `（${AI仅限范围话}）`);
    expect(叠.length).toBeGreaterThan(正文.length + 60);
    expect(收(叠)).toBe(正文);
    expect(收(补本人句(正文, { 跟进算的是谁: new Set(["甲", "乙"]) } as never))).toBe(正文);
    // 模型自己写的话不动
    expect(收(`${正文}\n\n以上三条先记住`)).toBe(`${正文}\n\n以上三条先记住`);
  });

  it("哪些话算让接着写；说了要写别的就不算", async () => {
    const { 要接着写 } = await import("@/lib/agent/answer-cap");
    for (const s of ["接着写", "继续", "继续啊", "请继续写", "好，接着写完", "往下写", "还没写完，补上", "剩下的也写出来", "剩下的呢", "可以，继续吧", "嗯，继续", "好的，请继续", "那就继续", "帮我接着写", "从断的地方接着写", "把它写完", "继续第三块", "接着写。前面不要重复", "接着写，把剩下的写完", "继续，后面两块也要", "继续写，谢谢", "接着写，写详细点", "继续，写详细点", "继续，写完整", "接着写，简短一点", "继续，一口气写完", "继续写，写完为止", "接着写。写细点"]) expect(要接着写(s), s).toBe(true);
    for (const s of ["继续跟进这位客户吗", "接着上次的沟通帮我记一条", "公海多少位", "接着写一条跟进：电话联系了", "接着写一封邮件给他", "继续说说这位客户的情况", "哪些跟进没写完", "剩下的客户帮我写一条跟进", "继续输出本月业绩", "继续，把公海客户列出来", "继续，公海多少位", "接着写，再写一封邮件给客户", "继续。帮我翻译成英文", "还没写完，先查本月业绩", "继续，写一封邮件", "继续，详细列客户"]) expect(要接着写(s), s).toBe(false);
  });
});

describe("正式回答看到的对话", () => {
  it("第一步没查数先写的长草稿不带进去（人没看过，带了就从草稿后面接着写，中间漏一截）；短的照旧带", async () => {
    剧 = { ...剧, 字数: 100 };
    决策话 = `草稿开头${"稿".repeat(1500)}`;
    await 问();
    expect(回答时对话).not.toContain("草稿开头");
    expect(回答时对话).toContain("（直接作答）");
    决策话 = "短草稿";
    await 问();
    expect(回答时对话).toContain("短草稿");
  });

  it("接着写：说清断在哪、往下写；平常的上文还是「不要重复回答」那句", async () => {
    剧 = { ...剧, 字数: 100 };
    await 问({ question: "接着写", history: [{ q: "写四块", a: "第一块写好，第二块断在这", 断: true }] });
    expect(回答时对话).toContain("断在「第一块写好，第二块断在这」这里");
    expect(回答时对话).toContain("从断的地方接着往下写");
    expect(回答时对话).not.toContain("不要重复回答里面的内容");
    决策话 = "短草稿"; // 接着写时短草稿也不带：带了照样漏一小截
    await 问({ question: "接着写", history: [{ q: "写四块", a: "断在这", 断: true }] });
    expect(回答时对话).not.toContain("短草稿");
    await 问({ question: "接着写", history: [{ q: "写四块", a: "四块都写好，收尾", 已完: true }] });
    expect(回答时对话).toContain("已经写完整了，没有被截断，结尾是「四块都写好，收尾」");
    expect(回答时对话).not.toContain("从断的地方接着往下写");
    await 问({ history: [{ q: "甲", a: "乙" }] });
    expect(回答时对话).toContain("不要重复回答里面的内容");
    expect(回答时对话).not.toContain("从断的地方接着往下写");
  });

  it("边写长文边调工具：那段长文人没看过，不带进正式回答；短的照旧带", async () => {
    剧 = { ...剧, 字数: 100 };
    决策话 = `草稿开头${"稿".repeat(1500)}`; 决策调 = ["explain_system_usage"];
    await 问();
    expect(回答时对话).toContain('"tool_calls"');
    expect(回答时对话).not.toContain("草稿开头");
    决策话 = "先查一下"; 决策调 = ["explain_system_usage"];
    await 问();
    expect(回答时对话).toContain("先查一下");
  });
});

describe("接写隔得远也接得上（T-0927）", () => {
  const 满 = async (文: string) => `${文}\n\n${(await import("@/lib/agent/answer-cap")).写满话}`;

  it("接写超过 6 轮：最早那句要求还在，一共仍只带 6 轮", async () => {
    const { 挑上文轮, 收上文们 } = await import("@/lib/agent/answer-cap");
    const 轮 = [{ q: "闲聊", a: "好" }, { q: `最早的要求${"要".repeat(400)}`, a: await 满("第1段") }];
    for (let i = 2; i <= 9; i++) 轮.push({ q: "接着写", a: await 满(`第${i}段`) });
    const 带 = 挑上文轮(轮, "接着写", 6);
    expect(带).toHaveLength(6);
    const 出 = 收上文们(带, "接着写", 200, 600);
    expect(出[0].q).toBe(轮[1].q);
    expect(出[5]).toEqual({ q: "接着写", a: "第9段", 断: true });
    expect(挑上文轮(轮, "公海多少位", 6)).toEqual(轮.slice(-6)); // 平常还是最近 6 轮
  });

  it("中间夹了别的问题再说接着写：断掉的那一答给全、放最后；夹得多也不丢", async () => {
    const { 挑上文轮, 收上文们 } = await import("@/lib/agent/answer-cap");
    const 文 = `第一块${"中".repeat(3000)}断在这`;
    const 轮 = [{ q: "写四块", a: await 满(文) }, ...Array.from({ length: 7 }, (_, i) => ({ q: `别的问题${i}`, a: `答${i}` }))];
    const 出 = 收上文们(挑上文轮(轮, "接着写", 6), "接着写", 200, 600);
    expect(出).toHaveLength(6);
    expect(出[5]).toEqual({ q: "写四块", a: 文, 断: true });
    expect(出[4].q).toBe("别的问题6");
  });

  it("已经接着写完了、或隔了别的问题只说「继续」：不翻旧的", async () => {
    const { 收上文们 } = await import("@/lib/agent/answer-cap");
    const 头 = { q: "写四块", a: await 满("断在这") };
    expect(收上文们([头, { q: "接着写", a: "全部写完" }, { q: "别的", a: "答" }], "接着写", 200, 600).some((x) => x.断)).toBe(false);
    expect(收上文们([头, { q: "别的", a: "答" }], "继续", 200, 600).some((x) => x.断)).toBe(false);
  });

  it("中间换过新的写作要求、或断处隔了超过 10 轮：不翻旧的，按最近一答处理", async () => {
    const { 挑上文轮, 收上文们 } = await import("@/lib/agent/answer-cap");
    const 头 = { q: "写四块", a: await 满("断在这") };
    const 有断 = (轮: { q: string; a: string }[], 问 = "接着写") => 收上文们(挑上文轮(轮, 问, 6), 问, 200, 600).some((x) => x.断);
    for (const q of ["写一封邮件", "起草一份通知", "拟个标题", "翻译成英文", "重写第一块", "把表格补上", "剩下的客户有谁", "剩下的三节也要", "生成一份报价邮件", "润色一下", "编一个案例", "再出一版方案"]) expect.soft(有断([头, { q, a: "好了" }]), q).toBe(false);
    // 查数的话里带「写、拟、剩下」这些字：不是新的写作要求，照样接回断的那一答
    for (const q of ["谁写的跟进最多", "这周写了多少跟进", "没写跟进的客户有哪些", "写了报价的客户有几个", "剩下的客户有多少", "拟签约的项目有几个", "翻译类客户有多少", "这周生成了多少报价", "本月生成多少报价"]) expect.soft(有断([头, { q, a: "答" }]), q).toBe(true);
    const 隔 = (n: number) => [头, ...Array.from({ length: n }, (_, i) => ({ q: `别的问题${i}`, a: `答${i}` }))];
    expect(有断(隔(10))).toBe(true);
    expect(有断(隔(11))).toBe(false);
    expect(有断(隔(1), "好，接着写")).toBe(true);
    // 新的写作要求自己写满了：接的是它
    expect(收上文们([头, { q: "写一封邮件", a: await 满("邮件断") }], "接着写", 200, 600).at(-1)).toEqual({ q: "写一封邮件", a: "邮件断", 断: true });
  });
});

describe("整段翻译成很多种语言、模型一个字没给：人总能看到一句话（T-1021）", () => {
  const 问句 = "把下面这段话翻译成 25 种语言：感谢您的来信，我们会尽快回复。";
  const 行 = (o: object) => `data: ${JSON.stringify(o)}\n\n`;
  const 想 = 行({ choices: [{ delta: { reasoning_content: "想" } }] });
  /** 决策步照常回；回答步换成给定的事件流。调工具 = 先查一次（回答边写边推），否则攒着推 */
  function 回答流(事件: string, { 调工具 = false, 挂着 = false } = {}) {
    let 调 = 调工具;
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      if (!(JSON.parse(String(init.body)) as { stream?: boolean }).stream) {
        const 工具 = 调 ? [{ id: "c1", type: "function", function: { name: "explain_system_usage", arguments: "{}" } }] : undefined;
        调 = false;
        return Response.json({ choices: [{ message: { content: "可以回答了", tool_calls: 工具 }, finish_reason: "stop" }] });
      }
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode(事件));
          if (!挂着) return c.close();
          init.signal!.addEventListener("abort", () => c.error(init.signal!.reason));
        },
      });
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    });
  }

  it.each([false, true])("只思考就正常收尾、正文是空的（先查过数 = %s）：重答仍空就换成固定话", async (调工具) => {
    回答流(想 + 行({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "data: [DONE]\n\n", { 调工具 });
    const { 没答成 } = await import("@/lib/agent/run");
    const r = await 问({ question: 问句 });
    expect(r.文).toBe(没答成);
    expect(r.屏).toBe(没答成);
  });

  it("分段的正文全是空白就收尾：屏上和存下来的都有固定话", async () => {
    回答流(想 + 行({ choices: [{ delta: { content: "\n\n" } }] }) + 行({ choices: [{ delta: { content: "  \n" }, finish_reason: "stop" }] }) + "data: [DONE]\n\n", { 调工具: true });
    const { 没答成 } = await import("@/lib/agent/run");
    const r = await 问({ question: 问句 });
    expect(r.文).toBe(没答成);
    expect(r.屏.trim()).toBe(没答成);
  });

  it("思考到一半上游卡住、超时：抛出说得清的一句话", async () => {
    const { 流式时限 } = await import("@/lib/llm-stream");
    const 原 = 流式时限.无新字;
    流式时限.无新字 = 50;
    try {
      回答流(想, { 挂着: true });
      await expect(问({ question: 问句 })).rejects.toThrow("回答还没开始就断了（网络不稳），再问一次试试");
    } finally {
      流式时限.无新字 = 原;
    }
  });
});
