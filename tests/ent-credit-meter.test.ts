/**
 * P2-L1e：AI 计量包装。用户 id、入口名都是编造的；授权状态直接注入（不读盘验签）。
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 入账, 余额, 对账 } from "@/lib/enterprise/credit";
import { 计量调用, 计量回执, 点数不足错, 请求号错, 清授权缓存, 每点token, 漏记统计, 清漏记统计, 超时退回一轮, 启动超时退回钟 } from "@/lib/enterprise/credit-meter";
import { 整理请求号 } from "@/lib/enterprise/recording/rec-jobs";
import { 记模型用量, 当前计量, 内容字符数, 标超时 } from "@/lib/enterprise/credit-meter-ctx";
import type { 授权, 授权状态 } from "@/lib/license";
import { chatJSON, chatTextStream } from "@/lib/llm";

const 基 = (改: Partial<授权> = {}): 授权 => ({ 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["*"], 签发时间: new Date().toISOString(), ...改 });
const 有效 = (改: Partial<授权> = {}): 授权状态 => ({ 状态: "有效", 授权: 基(改) });
const 不通过: [string, 授权状态][] = [
  ["缺失", { 状态: "缺失", 原因: "x" }],
  ["读不了", { 状态: "读不了", 原因: "x" }],
  ["签名不对", { 状态: "签名不对", 原因: "x" }],
  ["格式错误", { 状态: "格式错误", 原因: "x" }],
];
const 参数 = (授权状态: 授权状态, 点 = 10) => ({ 入口: "ai-test", 用户: "u1", 预估点数: 点, 授权状态 });

beforeEach(async () => {
  await resetDb();
  清授权缓存();
  清漏记统计();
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

  it("免费入口（E-771 名片免费）：计量模式下也直接放行，不冻结、不结算、不建账户", async () => {
    let 跑了 = 0;
    const r = await 计量调用({ ...参数(有效()), 免费: true }, async () => (跑了++, "ok"));
    expect(r).toBe("ok");
    expect(跑了).toBe(1);
    expect(await prisma.entCreditHold.count()).toBe(0);
    expect(await prisma.entCreditSettle.count()).toBe(0);
    expect(await prisma.entCreditAccount.count()).toBe(0);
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

describe("L1g 审查返工", () => {
  it("没有授权文件：不挂超时退回钟（c2 行为不变）", () => {
    expect(启动超时退回钟()).toBeNull();
    for (const [, 状态] of 不通过) expect(启动超时退回钟({ 授权状态: 状态 })).toBeNull();
    expect(启动超时退回钟({ 授权状态: 有效({ 点数月额: null, 点数只记账: false }) })).toBeNull();
  });

  it("计量模式：挂钟，启动先收一遍，超过 30 分钟的冻结退回、没到的不动", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    // 造两笔悬挂：一笔 40 分钟前、一笔刚冻
    const { 冻结 } = await import("@/lib/enterprise/credit");
    const a = await 冻结({ 入口: "t", 用户: "u1", 点数: 5, 授权: 基() });
    const b = await 冻结({ 入口: "t", 用户: "u1", 点数: 7, 授权: 基() });
    if (a.状态 !== "已冻结" || b.状态 !== "已冻结") throw new Error("冻结没成");
    await prisma.entCreditHold.update({ where: { id: a.冻结id }, data: { createdAt: new Date(Date.now() - 40 * 60_000) } });
    const r = await 超时退回一轮();
    expect(r).toMatchObject({ 笔数: 1, 点数: 5 });
    expect((await prisma.entCreditHold.findUniqueOrThrow({ where: { id: a.冻结id } })).status).toBe("已退回");
    expect((await prisma.entCreditHold.findUniqueOrThrow({ where: { id: b.冻结id } })).status).toBe("冻结中");
    const t = 启动超时退回钟({ 授权状态: 有效(), 间隔毫秒: 3_600_000 });
    expect(t).not.toBeNull();
    clearInterval(t!);
    await prisma.entCreditHold.update({ where: { id: b.冻结id }, data: { createdAt: new Date(Date.now() - 40 * 60_000) } });
    await 超时退回一轮();
  });

  it("取实耗给了 NaN / 抛错：改用上下文累计", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await 计量调用(参数(有效(), 10), async () => { 记模型用量(undefined, { total_tokens: 2500 }, 0); }, () => NaN);
    expect(await 余额()).toBe(97);
    await 计量调用(参数(有效(), 10), async () => { 记模型用量(undefined, { total_tokens: 1000 }, 0); }, () => { throw new Error("坏了"); });
    expect(await 余额()).toBe(96);
  });

  it("调过模型才抛错：按累计结算不退回；没调过才退回", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    await expect(计量调用(参数(有效(), 10), async () => { 记模型用量(undefined, { total_tokens: 3000 }, 0); throw new Error("回的不对"); })).rejects.toThrow("回的不对");
    expect(await 余额()).toBe(97);
    expect(await prisma.entCreditHold.findFirstOrThrow()).toMatchObject({ status: "已结算" });
  });

  it("点数不足 / 请求号错 经 计量回执 变成 {ok:false,error}，其他错原样抛", async () => {
    const r = await 计量回执(计量调用(参数(有效({ 点数月额: 1000 }), 10), async () => ({ ok: true as const })));
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("AI 点数不够了") });
    await 入账({ 点数: 100, 来源: "月额" });
    await 计量调用({ ...参数(有效(), 10), 请求号: "q9" }, async () => 1, () => 1);
    const r2 = await 计量回执(计量调用({ ...参数(有效(), 10), 请求号: "q9" }, async () => ({ ok: true as const })));
    expect(r2).toMatchObject({ ok: false, error: expect.stringContaining("请求号") });
    await expect(计量回执(Promise.reject(new Error("别的错")))).rejects.toThrow("别的错");
  });

  it("用户取值抛错（跳转 / 未登录）原样抛出，不当记账故障、不放行", async () => {
    let 跑了 = false;
    await expect(计量调用({ ...参数(有效(), 10), 用户: async () => { throw new Error("NEXT_REDIRECT"); } }, async () => { 跑了 = true; })).rejects.toThrow("NEXT_REDIRECT");
    expect(跑了).toBe(false);
    expect(漏记统计().次数).toBe(0);
  });

  it("记账故障放行：计一次漏记、fn 照跑", async () => {
    await 入账({ 点数: 100, 来源: "月额" });
    expect(await 计量调用(参数(有效(), NaN), async () => "ok")).toBe("ok");
    expect(漏记统计()).toMatchObject({ 次数: 1, 最近: { 入口: "ai-test", 类型: "冻结没成" } });
    expect(await prisma.auditLog.count({ where: { action: "credit_leak" } })).toBe(1);
  });

  it("读授权出错：按不计量放行", async () => {
    const 坏 = { get 状态(): never { throw new Error("读盘炸了"); } } as unknown as 授权状态;
    expect(await 计量调用(参数(坏), async () => "ok")).toBe("ok");
    expect(await prisma.entCreditHold.count()).toBe(0);
  });

  it("内容字符数：字符串、数组（只数文本段）、null", () => {
    expect(内容字符数("你好")).toBe(2);
    expect(内容字符数([{ type: "text", text: "你好吗" }, { type: "image_url", image_url: { url: "x".repeat(999) } }, "ab"])).toBe(5);
    expect(内容字符数(null)).toBe(0);
  });

  it("录音整理请求号：不带现在，同一次尝试稳定、重试（endedAt 变）才换", () => {
    const r = { id: "r1", asrTaskId: "[{\"t\":\"9\"}]", asrSubmittedAt: new Date(1000), endedAt: null };
    expect(整理请求号(r)).toBe(整理请求号({ ...r }));
    expect(整理请求号(r)).not.toBe(整理请求号({ ...r, endedAt: new Date(5000) }));
  });

  describe("AI 调用超时那一次不扣点（E-771 第 2 条）", () => {
    const 原 = globalThis.fetch;
    beforeEach(() => {
      process.env.LLM_API_KEY = "k";
      process.env.LLM_BASE_URL = "https://relay.invalid/v1";
      process.env.LLM_MODEL = "m";
    });
    afterEach(() => {
      globalThis.fetch = 原;
      delete process.env.LLM_API_KEY;
      delete process.env.LLM_BASE_URL;
      delete process.env.LLM_MODEL;
    });
    const 超时 = () => new DOMException("The operation was aborted due to timeout", "TimeoutError");
    async function 核全退(余额应为: number, 点数 = 100) {
      expect(await 余额()).toBe(余额应为);
      expect(await prisma.entCreditHold.findFirstOrThrow()).toMatchObject({ status: "已退回" });
      expect(await prisma.entCreditSettle.count()).toBe(0); // 实耗记 0：连结算行都没有
      expect(await prisma.entCreditRefund.findFirstOrThrow()).toMatchObject({ reason: "AI超时", points: 10 });
      expect(点数).toBeGreaterThan(0);
    }

    it("原样的 TimeoutError：整笔退回，哪怕前面几步已经记过用量", async () => {
      await 入账({ 点数: 100, 来源: "月额" });
      await expect(计量调用(参数(有效(), 10), async () => { 记模型用量(undefined, { total_tokens: 5000 }, 0); throw 超时(); })).rejects.toThrow(/timeout/);
      await 核全退(100);
    });

    it("llm.ts 改写成人话后打了超时记号的错：同样整笔退回", async () => {
      await 入账({ 点数: 100, 来源: "月额" });
      await expect(计量调用(参数(有效(), 10), async () => { 记模型用量(undefined, { total_tokens: 5000 }, 0); throw 标超时(new Error("AI 响应超时，请稍后重试")); })).rejects.toThrow("AI 响应超时");
      await 核全退(100);
    });

    it("非流式 chatJSON 超时：退回，错误文案不变", async () => {
      globalThis.fetch = (async () => { throw 超时(); }) as typeof fetch;
      await 入账({ 点数: 100, 来源: "月额" });
      await expect(计量调用(参数(有效(), 10), () => chatJSON("hi", { 不重发: true }))).rejects.toThrow("AI 响应超时，请稍后重试");
      await 核全退(100);
    });

    it("流式读到一半超时（已写出一大段字）：退回、不按字符结算，文案同原来的「断了」", async () => {
      const 编 = new TextEncoder();
      let 已发 = false;
      globalThis.fetch = (async () => {
        const body = new ReadableStream({
          pull(c) {
            if (已发) return c.error(超时());
            已发 = true;
            c.enqueue(编.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "你".repeat(3000) } }] })}\n\n`));
          },
        });
        return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
      }) as typeof fetch;
      await 入账({ 点数: 100, 来源: "月额" });
      await expect(计量调用(参数(有效(), 10), () => chatTextStream([{ role: "user", content: "hi" }], {}, () => {}))).rejects.toThrow(/写到一半断了/);
      await 核全退(100);
    });

    it("流式一个字没出就超时：退回", async () => {
      globalThis.fetch = (async () => new Response(new ReadableStream({ pull(c) { c.error(超时()); } }), { status: 200, headers: { "content-type": "text/event-stream" } })) as typeof fetch;
      await 入账({ 点数: 100, 来源: "月额" });
      await expect(计量调用(参数(有效(), 10), () => chatTextStream([{ role: "user", content: "hi" }], {}, () => {}))).rejects.toThrow(/还没开始就断了/);
      await 核全退(100);
    });

    it("只记账模式超时同样退回（余额不因这一次变负）", async () => {
      await 入账({ 点数: 100, 来源: "月额" });
      await expect(计量调用(参数(有效({ 点数只记账: true }), 10), async () => { 记模型用量(undefined, { total_tokens: 5000 }, 0); throw 超时(); })).rejects.toThrow();
      await 核全退(100);
    });

    it("任何 TimeoutError 都整笔退（不限模型那一句，比如名单下载）；原因仍是「AI超时」", async () => {
      await 入账({ 点数: 100, 来源: "月额" });
      const e = new Error("制裁名单下载超时");
      e.name = "TimeoutError";
      await expect(计量调用(参数(有效(), 10), async () => { 记模型用量(undefined, { total_tokens: 8000 }, 0); throw e; })).rejects.toThrow(/制裁名单/);
      await 核全退(100);
    });

    it("AI 超时原因是「AI超时」，悬挂收回仍是「超时」，两条对得开", async () => {
      await 入账({ 点数: 100, 来源: "月额" });
      const { 冻结 } = await import("@/lib/enterprise/credit");
      const h = await 冻结({ 入口: "t", 用户: "u9", 点数: 4, 授权: 基() });
      if (h.状态 !== "已冻结") throw new Error("冻结没成");
      await prisma.entCreditHold.update({ where: { id: h.冻结id }, data: { createdAt: new Date(Date.now() - 40 * 60_000) } });
      await expect(计量调用(参数(有效(), 10), async () => { throw 超时(); })).rejects.toThrow();
      expect(await 超时退回一轮(30 * 60_000)).toMatchObject({ 笔数: 1, 点数: 4 });
      const 退 = await prisma.entCreditRefund.findMany();
      expect(退.map((r) => r.reason).sort()).toEqual(["AI超时", "超时"]);
      expect(退.find((r) => r.points === 10)?.reason).toBe("AI超时");
      expect(退.find((r) => r.points === 4)?.reason).toBe("超时");
      expect(await 余额()).toBe(100);
    });

    it("是超时错处注明：任何 TimeoutError 都整笔退，新加计量入口要注意", () => {
      const src = fs.readFileSync(path.resolve(__dirname, "../src/lib/enterprise/credit-meter.ts"), "utf8");
      expect(src).toContain("任何 TimeoutError 都整笔退，新加计量入口要注意。");
    });

    it("非超时的抛错行为不变：调过模型按累计结算", async () => {
      await 入账({ 点数: 100, 来源: "月额" });
      await expect(计量调用(参数(有效(), 10), async () => { 记模型用量(undefined, { total_tokens: 3000 }, 0); throw new Error("回的不对"); })).rejects.toThrow("回的不对");
      expect(await 余额()).toBe(97);
    });
  });

  describe("流式中途断开", () => {
    const 原 = globalThis.fetch;
    beforeEach(() => {
      process.env.LLM_API_KEY = "k";
      process.env.LLM_BASE_URL = "https://relay.invalid/v1";
      process.env.LLM_MODEL = "m";
    });
    afterEach(() => {
      globalThis.fetch = 原;
      delete process.env.LLM_API_KEY;
      delete process.env.LLM_BASE_URL;
      delete process.env.LLM_MODEL;
    });
    it("已写出的字按字符估结算，不退回", async () => {
      const 编 = new TextEncoder();
      let 已发 = false;
      globalThis.fetch = (async () => {
        const body = new ReadableStream({
          pull(c) {
            if (已发) return c.error(new Error("断了"));
            已发 = true;
            c.enqueue(编.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: "你".repeat(3000) } }] })}\n\n`));
          },
        });
        return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
      }) as typeof fetch;
      await 入账({ 点数: 100, 来源: "月额" });
      await expect(计量调用(参数(有效(), 10), () => chatTextStream([{ role: "user", content: "hi" }], {}, () => {}))).rejects.toThrow(/断了/);
      expect(await 余额()).toBeLessThan(100);
      expect(await prisma.entCreditHold.findFirstOrThrow()).toMatchObject({ status: "已结算" });
    });
  });
});
