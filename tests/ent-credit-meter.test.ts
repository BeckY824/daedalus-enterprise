/**
 * P2-L1e：AI 计量包装。用户 id、入口名都是编造的；授权状态直接注入（不读盘验签）。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 入账, 余额, 对账 } from "@/lib/enterprise/credit";
import { 计量调用, 点数不足错, 请求号错, 清授权缓存, 每点token } from "@/lib/enterprise/credit-meter";
import { 记模型用量, 当前计量 } from "@/lib/enterprise/credit-meter-ctx";
import type { 授权, 授权状态 } from "@/lib/license";
import { chatJSON } from "@/lib/llm";

const 基 = (改: Partial<授权> = {}): 授权 => ({ 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["*"], 签发时间: "2026-12-01T00:00:00Z", ...改 });
const 有效 = (改: Partial<授权> = {}): 授权状态 => ({ 状态: "有效", 授权: 基(改) });
const 不通过: [string, 授权状态][] = [
  ["缺失", { 状态: "缺失", 原因: "x" }],
  ["读不了", { 状态: "读不了", 原因: "x" }],
  ["签名不对", { 状态: "签名不对", 原因: "x" }],
  ["过期", { 状态: "过期", 原因: "x", 授权: 基() }],
  ["格式错误", { 状态: "格式错误", 原因: "x" }],
];
const 参数 = (授权状态: 授权状态, 点 = 10) => ({ 入口: "ai-test", 用户: "u1", 预估点数: 点, 授权状态 });

beforeEach(async () => {
  await resetDb();
  清授权缓存();
});
afterEach(async () => {
  const r = await 对账();
  expect(r, JSON.stringify(r)).toMatchObject({ 成立: true });
});

describe("不计量：fn 照常跑、账本 0 行", () => {
  it("没有授权文件（读真实授权：c2 现状）", async () => {
    let 跑了 = 0;
    const r = await 计量调用({ 入口: "ai-test", 用户: "u1", 预估点数: 10 }, async () => (跑了++, "ok"));
    expect(r).toBe("ok");
    expect(跑了).toBe(1);
    expect(await prisma.entCreditHold.count()).toBe(0);
    expect(await prisma.entCreditAccount.count()).toBe(0);
  });

  for (const [名, 状态] of 不通过) {
    it(`授权状态「${名}」`, async () => {
      expect(await 计量调用(参数(状态), async () => "ok")).toBe("ok");
      expect(await prisma.entCreditHold.count()).toBe(0);
      expect(await prisma.entCreditAccount.count()).toBe(0);
    });
  }

  it("授权有效但没写点数（月额 null 且不记账）", async () => {
    expect(await 计量调用(参数(有效({ 点数月额: null, 点数只记账: false })), async () => "ok")).toBe("ok");
    expect(await prisma.entCreditHold.count()).toBe(0);
  });

  it("用户是函数时，不计量不会去取用户", async () => {
    let 取了 = 0;
    await 计量调用({ ...参数(不通过[0][1]), 用户: async () => (取了++, "u1") }, async () => 1);
    expect(取了).toBe(0);
  });

  it("BYOK 不计量", async () => {
    await 计量调用({ ...参数(有效()), BYOK: true }, async () => 1);
    expect(await prisma.entCreditHold.count()).toBe(0);
  });
});

describe("计量模式", () => {
  it("成功：冻结后按实耗结算（取实耗给了就用它），多冻的退回", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    const r = await 计量调用(参数(有效(), 10), async () => "答", () => 3);
    expect(r).toBe("答");
    expect(await 余额()).toBe(97);
    expect(await prisma.entCreditHold.findFirstOrThrow()).toMatchObject({ status: "已结算", entry: "ai-test", userId: "u1" });
  });

  it("成功：没给取实耗，用上下文里累计的用量折点数（有 usage 用 usage）", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 计量调用(参数(有效(), 10), async () => {
      记模型用量(undefined, { prompt_tokens: 1200, completion_tokens: 800 }, 0); // 2000 token = 2 点
      记模型用量(undefined, { total_tokens: 1500 }, 0); // 再 1500 → 共 3500 = 4 点（向上取整）
    });
    expect(每点token).toBe(1000);
    expect(await 余额()).toBe(96);
  });

  it("没有 usage：按字符估（请求字符 + 输出字符，2 字符 1 token）", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 计量调用(参数(有效(), 10), async () => {
      记模型用量({}, undefined, 4000); // 无请求字符记录，只算输出 4000 字符 = 2000 token = 2 点
      expect(当前计量()?.估算次数).toBe(1);
    });
    expect(await 余额()).toBe(98);
  });

  it("fn 抛错：全额退回、错误原样抛出", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await expect(计量调用(参数(有效(), 10), async () => { throw new Error("模型挂了"); })).rejects.toThrow("模型挂了");
    expect(await 余额()).toBe(100);
    expect(await prisma.entCreditHold.findFirstOrThrow()).toMatchObject({ status: "已退回" });
  });

  it("余额不足：拦下，fn 不跑，不留冻结行", async () => {
    await 入账({ 点数: 5, 来源: "月额" });
    let 跑了 = false;
    await expect(计量调用(参数(有效(), 10), async () => { 跑了 = true; })).rejects.toBeInstanceOf(点数不足错);
    expect(跑了).toBe(false);
    expect(await 余额()).toBe(5);
    expect(await prisma.entCreditHold.count()).toBe(0);
  });

  it("只记账：冻结不拦（余额可变负），照样结算", async () => {
    let 跑了 = false;
    await 计量调用(参数(有效({ 点数月额: null, 点数只记账: true }), 10), async () => { 跑了 = true; }, () => 4);
    expect(跑了).toBe(true);
    expect(await 余额()).toBe(-4);
    expect(await prisma.entCreditHold.findFirstOrThrow()).toMatchObject({ status: "已结算", ledgerOnly: true });
  });

  it("嵌套：外层已在计量，内层直接放行不二次冻结", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 计量调用(参数(有效(), 10), async () => {
      await 计量调用(参数(有效(), 10), async () => 1);
    }, () => 2);
    expect(await prisma.entCreditHold.count()).toBe(1);
    expect(await 余额()).toBe(98);
  });

  it("请求号已收口 / 冲突：不放行", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 计量调用({ ...参数(有效(), 10), 请求号: "q1" }, async () => 1, () => 1);
    let 跑了 = false;
    await expect(计量调用({ ...参数(有效(), 10), 请求号: "q1" }, async () => { 跑了 = true; })).rejects.toBeInstanceOf(请求号错);
    expect(跑了).toBe(false);
    expect(await 余额()).toBe(99);
  });
});

describe("llm.ts 钩子：回包 usage 记进计量上下文", () => {
  const 原 = globalThis.fetch;
  beforeEach(() => {
    process.env.LLM_API_KEY = "test-key";
    process.env.LLM_BASE_URL = "https://relay.invalid/v1";
    process.env.LLM_MODEL = "m";
  });
  afterEach(() => {
    globalThis.fetch = 原;
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_BASE_URL;
    delete process.env.LLM_MODEL;
  });
  const 回 = (usage?: unknown) =>
    (globalThis.fetch = (async () =>
      new Response(JSON.stringify({ choices: [{ message: { content: '{"a":1}' }, finish_reason: "stop" }], ...(usage ? { usage } : {}) }), { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch);

  it("有 usage：按 usage 结算（2500 token = 3 点）", async () => {
    回({ prompt_tokens: 2000, completion_tokens: 500, total_tokens: 2500 });
    await 入账({ 点数: 100, 来源: "月额" });
    expect(await 计量调用(参数(有效(), 10), () => chatJSON("你好"))).toEqual({ a: 1 });
    expect(await 余额()).toBe(97);
  });

  it("没有 usage：按字符兜底（至少 1 点），不报错", async () => {
    回();
    await 入账({ 点数: 100, 来源: "月额" });
    await 计量调用(参数(有效(), 10), () => chatJSON("你好"));
    expect(await 余额()).toBe(99);
  });

  it("没有计量（无授权）：chatJSON 照常，账本 0 行", async () => {
    回({ total_tokens: 99999 });
    expect(await chatJSON("你好")).toEqual({ a: 1 });
    expect(await prisma.entCreditHold.count()).toBe(0);
  });
});
