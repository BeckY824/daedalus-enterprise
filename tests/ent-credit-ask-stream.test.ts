/**
 * P2-L1h：AI 问答（/api/ai/stream 的 agent 模式）接点数计量。
 * 模型用 fetch 假回包（chat/completions），runAgent 换成「先非流式一次、再流式一次」的两步脚本，
 * 其余（计量调用、llm.ts、credit 账本、带额度）全是真的。授权状态通过 mock 读授权 注入。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 入账, 余额, 冻结, 对账 } from "@/lib/enterprise/credit";
import { 清授权缓存 } from "@/lib/enterprise/credit-meter";
import { 重置模型探测 } from "@/lib/llm";
import type { 授权, 授权状态 } from "@/lib/license";
import { setSetting } from "@/lib/settings";
import { 点数配置键 } from "@/lib/enterprise/credit-meter";

let 授权态: 授权状态 = { 状态: "缺失", 原因: "x" };
const 基 = (改: Partial<授权> = {}): 授权 => ({ 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["*"], 签发时间: new Date().toISOString(), ...改 });
const 有效 = (): 授权状态 => ({ 状态: "有效", 授权: 基() });

vi.mock("@/lib/license", async (orig) => ({ ...(await orig<typeof import("@/lib/license")>()), 读授权: () => 授权态 }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1", name: "张三" }) }));
const 业务 = vi.hoisted(() => ({ 项目模式: false, 次数: 0 }));
const 名片扫描 = vi.hoisted(() => ({ 次数: 0 }));
vi.mock("@/lib/card-scan/agent-prompt", async (orig) => {
  const m = await orig<typeof import("@/lib/card-scan/agent-prompt")>();
  return { ...m, 收名片卡们: ((...a: Parameters<typeof m.收名片卡们>) => (名片扫描.次数++, m.收名片卡们(...a))) as typeof m.收名片卡们 };
});
vi.mock("@/lib/business", async () => {
  const { DEFAULT_BUSINESS } = await import("@/lib/business-config");
  return { getBusiness: async () => (业务.次数++, { ...DEFAULT_BUSINESS, projectMode: 业务.项目模式 }) };
});
vi.mock("@/lib/enterprise/view-as", async (orig) => ({ ...(await orig<typeof import("@/lib/enterprise/view-as")>()), 正在切换视图: async () => false, 视图外部拦: async () => {} }));
const 频控 = vi.hoisted(() => ({ 等: null as number | null }));
vi.mock("@/lib/ai-quota-db", () => ({ consumeUserAiQuotaPersist: async () => 频控.等 }));
vi.mock("@/lib/ai-usage", () => ({ recordAiUse: async () => {} }));

let runAgent调用 = 0, 收到的上文: unknown;
vi.mock("@/lib/agent/run", () => ({
  runAgent: async (_a: { history?: unknown }, ev: { onToken?: (t: string) => void }) => {
    runAgent调用++; 收到的上文 = _a.history;
    const { chatJSON, chatTextStream } = await import("@/lib/llm");
    await chatJSON("先决策一步"); // 非流式一次
    const text = await chatTextStream([{ role: "user", content: "你好" }], { maxTokens: 100 }, (t) => ev.onToken?.(t)); // 流式一次
    return { text, records: [], customers: [], proposals: [], steps: 2 };
  },
}));

import { POST } from "@/app/api/ai/stream/route";

const 请求体们: Record<string, unknown>[] = [];
const 原 = globalThis.fetch;
/** 流式回包：两个字 + 可选的 usage 末块（include_usage 的真实形状：choices 为空、usage 有值） */
function sse(带usage: boolean): Response {
  const 行 = [
    { choices: [{ delta: { content: "你" } }] },
    { choices: [{ delta: { content: "好" }, finish_reason: "stop" }] },
    ...(带usage ? [{ choices: [], usage: { prompt_tokens: 700, completion_tokens: 100, total_tokens: 800 } }] : []),
  ];
  const text = 行.map((o) => `data: ${JSON.stringify(o)}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(text, { status: 200, headers: { "content-type": "text/event-stream" } });
}
function 装假模型(opt: { 流式带usage?: boolean; 拒stream_options?: boolean } = {}) {
  globalThis.fetch = (async (_u: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    请求体们.push(body);
    if (body.stream) {
      if (opt.拒stream_options && body.stream_options) return new Response('{"error":{"message":"Unrecognized request argument supplied: stream_options"}}', { status: 400 });
      return sse(opt.流式带usage ?? true);
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"a":1}' }, finish_reason: "stop" }], usage: { prompt_tokens: 1000, completion_tokens: 200, total_tokens: 1200 } }), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
}

async function 问(extra: Record<string, unknown> = {}) {
  const res = await POST(new Request("http://x/api/ai/stream", { method: "POST", body: JSON.stringify({ mode: "agent", question: "你好呀", ...extra }) }));
  const 事件 = (await res.text())
    .split("\n\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l.replace(/^data: /, "")) as Record<string, unknown>);
  return { status: res.status, 事件 };
}

beforeEach(async () => {
  await resetDb();
  清授权缓存();
  重置模型探测();
  runAgent调用 = 0;
  频控.等 = null;
  业务.项目模式 = false;
  业务.次数 = 0;
  请求体们.length = 0;
  授权态 = { 状态: "缺失", 原因: "x" };
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_BASE_URL = "https://relay.invalid/v1";
  process.env.LLM_MODEL = "m";
});
afterEach(async () => {
  globalThis.fetch = 原;
  delete process.env.LLM_API_KEY;
  delete process.env.LLM_BASE_URL;
  delete process.env.LLM_MODEL;
  expect(await 对账()).toMatchObject({ 成立: true });
});

describe("没有授权文件（c2 现状）：问答和以前一样", () => {
  it("流格式：只有 token、token、result 三条；请求体不带 stream_options；账本 0 行", async () => {
    装假模型();
    const r = await 问();
    expect(r.status).toBe(200);
    expect(r.事件.map((e) => e.type)).toEqual(["token", "token", "result"]);
    expect(r.事件[2]).toMatchObject({ type: "result", ok: true, answer: { text: "你好" } });
    expect(请求体们.length).toBe(2);
    for (const b of 请求体们) expect(b).not.toHaveProperty("stream_options");
    expect(await prisma.entCreditHold.count()).toBe(0);
    expect(await prisma.entCreditAccount.count()).toBe(0);
  });

  it("上一答写满、这次说接着写：接口把那一答全文交给模型并标断；浏览器自己带的断不认", async () => {
    const { 写满话 } = await import("@/lib/agent/answer-cap");
    const { 带法 } = await import("@/lib/agent/carry-turns");
    装假模型();
    const 正文 = `第一块${"中".repeat(3000)}断在这`;
    await 问({ question: "接着写", history: [{ q: "写四块讲义", a: `${正文}\n\n${写满话}` }] });
    expect(收到的上文).toEqual([{ q: "写四块讲义", a: 正文, 断: true }]);
    await 问({ question: "公海多少位", history: [{ q: "写四块讲义", a: 正文, 断: true }] });
    expect(收到的上文).toEqual([{ q: "写四块讲义", a: 正文.slice(0, 带法.近答) }]); // 最近几轮的答带多长（T-1829）
  });

  it("授权状态不通过 / 有效但没写点数：同样不计量", async () => {
    装假模型();
    for (const s of [{ 状态: "签名不对", 原因: "x" }, { 状态: "有效", 授权: 基({ 点数月额: null, 点数只记账: false }) }] as 授权状态[]) {
      授权态 = s;
      清授权缓存();
      const r = await 问();
      expect(r.事件.map((e) => e.type)).toEqual(["token", "token", "result"]);
    }
    expect(await prisma.entCreditHold.count()).toBe(0);
  });

  it("坏请求号参数（questionId 不合格）也不影响：忽略它", async () => {
    装假模型();
    const r = await 问({ questionId: "x" });
    expect(r.事件[r.事件.length - 1]).toMatchObject({ ok: true });
  });
});

describe("计量模式：一问冻一次，整轮累计结算", () => {
  it("两步模型调用（非流式 1200 + 流式 usage 800 = 2000 token）= 一笔冻结、结算 2 点；流式请求带 include_usage，非流式不带", async () => {
    授权态 = 有效();
    装假模型();
    await 入账({ 点数: 100, 来源: "月额" });
    const r = await 问({ questionId: "q-aaaa-0001" });
    expect(r.事件.map((e) => e.type)).toEqual(["token", "token", "result"]);
    expect(r.事件[2]).toMatchObject({ ok: true });
    const 流式 = 请求体们.filter((b) => b.stream);
    expect(流式.length).toBe(1);
    expect(流式[0].stream_options).toEqual({ include_usage: true });
    expect(请求体们.filter((b) => !b.stream)[0]).not.toHaveProperty("stream_options");
    expect(await prisma.entCreditHold.count()).toBe(1);
    const h = await prisma.entCreditHold.findFirstOrThrow();
    expect(h).toMatchObject({ entry: "ai-ask", status: "已结算", userId: "u1" });
    expect(await 余额()).toBe(98);
  });

  it("模拟「回包没有 usage」：流式末块不带 usage → 按字符兜底，不报错，仍结算（非流式的 1200 照算）", async () => {
    授权态 = 有效();
    装假模型({ 流式带usage: false });
    await 入账({ 点数: 100, 来源: "月额" });
    const r = await 问();
    expect(r.事件[r.事件.length - 1]).toMatchObject({ type: "result", ok: true });
    expect((await prisma.entCreditHold.findFirstOrThrow()).status).toBe("已结算");
    const 余 = await 余额();
    expect(余).toBeGreaterThanOrEqual(97); // 1200 token + 少量字符估算 = 2 点（最多 3）
    expect(余).toBeLessThanOrEqual(98);
  });

  it("中转站不认 stream_options（400）：去掉参数重发一次，答案照常，按字符兜底；之后不再带", async () => {
    授权态 = 有效();
    装假模型({ 拒stream_options: true, 流式带usage: false });
    await 入账({ 点数: 100, 来源: "月额" });
    const r = await 问();
    expect(r.事件.map((e) => e.type)).toEqual(["token", "token", "result"]);
    expect(r.事件[2]).toMatchObject({ ok: true });
    const 流式 = 请求体们.filter((b) => b.stream);
    expect(流式.length).toBe(2);
    expect(流式[0]).toHaveProperty("stream_options");
    expect(流式[1]).not.toHaveProperty("stream_options");
    await 问();
    expect(请求体们.filter((b) => b.stream).slice(2).every((b) => !("stream_options" in b))).toBe(true);
  });

  it("agent 抛错（用户看到错误）：已经调过模型的按累计结算，不抛 500", async () => {
    授权态 = 有效();
    装假模型();
    await 入账({ 点数: 100, 来源: "月额" });
    const llm = await import("@/lib/llm");
    vi.spyOn(llm, "chatTextStream").mockRejectedValueOnce(new Error("回答还没开始就断了"));
    const r = await 问();
    expect(r.status).toBe(200);
    expect(r.事件[r.事件.length - 1]).toMatchObject({ type: "result", ok: false });
    vi.restoreAllMocks();
  });
});

describe("点数不足 / 重复请求", () => {
  it("点数不足：流里一条看得见的提示，正常结束（200），不调模型", async () => {
    授权态 = 有效();
    装假模型();
    await 入账({ 点数: 5, 来源: "月额" });
    await setSetting(点数配置键, { "ai-ask": 15 }); // 默认只冻 1 点，这里用配置把预估调到 15，余额 5 才不够
    const r = await 问();
    expect(r.status).toBe(200);
    expect(r.事件).toHaveLength(1);
    expect(r.事件[0]).toMatchObject({ type: "result", ok: false });
    expect(String(r.事件[0].error)).toMatch(/点数/);
    expect(runAgent调用).toBe(0);
    expect(请求体们.length).toBe(0);
    expect(await 余额()).toBe(5);
  });

  it("同一请求号命中「已冻结（重复）」：不再调模型，直接回「这个问题正在处理」，原笔不动", async () => {
    授权态 = 有效();
    装假模型();
    await 入账({ 点数: 100, 来源: "月额" });
    const 先 = await 冻结({ 入口: "ai-ask", 用户: "u1", 点数: 15, 请求号: "ask-q-dupe-0001", 授权: 基() });
    expect(先.状态).toBe("已冻结");
    const r = await 问({ questionId: "q-dupe-0001" });
    expect(r.status).toBe(200);
    expect(r.事件).toEqual([{ type: "result", ok: false, error: "这个问题正在处理，请稍等" }]);
    expect(runAgent调用).toBe(0);
    expect(请求体们.length).toBe(0);
    expect(await prisma.entCreditHold.count()).toBe(1);
    expect((await prisma.entCreditHold.findFirstOrThrow()).status).toBe("冻结中");
    expect(await 余额()).toBe(85);
    // 原笔收口后就不是重复了：已收口 → 请求号错，也不调模型
    const h = await prisma.entCreditHold.findFirstOrThrow();
    const { 退回 } = await import("@/lib/enterprise/credit");
    await 退回(h.id, "测试");
    const r2 = await 问({ questionId: "q-dupe-0001" });
    expect(r2.事件[0]).toMatchObject({ type: "result", ok: false });
    expect(runAgent调用).toBe(0);
  });
});

describe("点数基准走配置（只记账不拦）", () => {
  it("没配置：ai-ask 按默认预估冻结（X-187：普通对话 1 点）", async () => {
    授权态 = 有效();
    装假模型();
    await 入账({ 点数: 100, 来源: "月额" });
    await 问({ questionId: "q-cfg-0001" });
    const h = await prisma.entCreditHold.findFirstOrThrow();
    expect(h.points).toBe(1);
  });

  it("配置覆盖默认：冻结点数跟配置走", async () => {
    授权态 = 有效();
    装假模型();
    await 入账({ 点数: 100, 来源: "月额" });
    await setSetting(点数配置键, { "ai-ask": 7 });
    await 问({ questionId: "q-cfg-0002" });
    const h = await prisma.entCreditHold.findFirstOrThrow();
    expect(h.points).toBe(7);
  });

  it("配置不合法（负数、非数字）：用默认", async () => {
    授权态 = 有效();
    装假模型();
    await 入账({ 点数: 100, 来源: "月额" });
    await setSetting(点数配置键, { "ai-ask": -3 });
    await 问({ questionId: "q-cfg-0003" });
    expect((await prisma.entCreditHold.findFirstOrThrow()).points).toBe(1);
  });
});

describe("E-771 路由级：名片识别免费", () => {
  const 卡 = { id: "card-mabc123", kind: "add_lead", reason: "x", name: "远航贸易", contact: "王五", phone: "", source: "展会|张三", status: "待跟进", remark: "" };
  beforeEach(() => {
    process.env.CRM_ENTERPRISE = "1";
  });
  afterEach(() => {
    delete process.env.CRM_ENTERPRISE;
  });

  it("企业版 + 只用项目 + 带有效名片：计量模式下不冻结、不结算、不建账户，答案照出", async () => {
    授权态 = 有效();
    业务.项目模式 = true;
    装假模型();
    await 入账({ 点数: 100, 来源: "月额" });
    const r = await 问({ questionId: "q-card-0001", cards: [卡] });
    expect(r.事件[r.事件.length - 1]).toMatchObject({ type: "result", ok: true });
    expect(runAgent调用).toBe(1);
    expect(await prisma.entCreditHold.count()).toBe(0);
    expect(await prisma.entCreditSettle.count()).toBe(0);
    expect(await 余额()).toBe(100);
  });

  it("没有授权（c2）：带名片也不为「免费」判定多读设置（收名片卡们 只在主体里算 1 次，计量模式下判免费才多算 1 次）", async () => {
    业务.项目模式 = true;
    装假模型();
    授权态 = { 状态: "缺失", 原因: "x" };
    名片扫描.次数 = 0;
    await 问({ questionId: "q-card-0004", cards: [卡] });
    expect(名片扫描.次数).toBe(1);
    expect(await prisma.entCreditHold.count()).toBe(0);
    授权态 = 有效();
    清授权缓存();
    名片扫描.次数 = 0;
    await 问({ questionId: "q-card-0005", cards: [卡] });
    expect(名片扫描.次数).toBe(2);
  });

  it("对照：同样带名片但没开只用项目，照普通问题计量", async () => {
    授权态 = 有效();
    业务.项目模式 = false;
    装假模型();
    await 入账({ 点数: 100, 来源: "月额" });
    await 问({ questionId: "q-card-0002", cards: [卡] });
    expect(await prisma.entCreditHold.count()).toBe(1);
  });
});

describe("频控在计量之前", () => {
  it("被频控挡下：不冻结、不退回、不调模型；余额为 0 时提示也是太频繁而不是点数不足", async () => {
    授权态 = 有效();
    装假模型();
    频控.等 = 7;
    const r = await 问({ questionId: "q-rate-0001" });
    expect(r.事件[r.事件.length - 1]).toMatchObject({ type: "result", ok: false });
    expect(String(r.事件[r.事件.length - 1].error)).toContain("太频繁");
    expect(String(r.事件[r.事件.length - 1].error)).not.toContain("点数不足");
    expect(runAgent调用).toBe(0);
    expect(await prisma.entCreditHold.count()).toBe(0);
    expect(await prisma.entCreditRefund.count()).toBe(0);
    expect(await prisma.entCreditSettle.count()).toBe(0);
  });
});
