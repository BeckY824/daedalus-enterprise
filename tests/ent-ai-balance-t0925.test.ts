/**
 * T-0925 AI 账户余额不足：员工看到的话不提余额 / 供应商，能管设置的系统管理员只收一条站内通知；恢复后再断才再发；并发只一条。
 * fetch 打桩，不连真接口；时刻一律注入。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 企业版: true, 库坏: null as null | (() => Promise<never>) }));
// 库坏 有值时，Setting 的读走它（装写库失败 / 卡住）
vi.mock("@/lib/prisma", async (原) => {
  const m = await 原<typeof import("@/lib/prisma")>();
  return { ...m, prisma: new Proxy(m.prisma, { get: (t, p) => (p === "setting" && mocks.库坏 ? new Proxy(m.prisma.setting, { get: (s, k) => (k === "findUnique" ? mocks.库坏 : Reflect.get(s, k)) }) : Reflect.get(t, p)) }) };
});
vi.mock("@/lib/enterprise/switch", async (原) => ({ ...(await 原<typeof import("@/lib/enterprise/switch")>()), 企业版: () => mocks.企业版 }));

import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { resetDb } from "./reset";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { chatJSON, chatTextStream, testLlm } from "@/lib/llm";
import { 企业通道 } from "@/lib/research/ent-channel";
import { AI整理名片 } from "@/lib/card-scan/server/ai-call";
import { 认余额不足, 记AI恢复, 静默毫秒, AI停用话 } from "@/lib/enterprise/ai-balance";

const 账户 = { baseUrl: "https://relay.example.com/v1", apiKey: "test-key", model: "m" };
const 正文 = '{"error":{"code":"insufficient_user_quota","message":"credit insufficient balance: balance=12 required=34"}}';
// 真实回包的形状（数字是编的）：400，message 以 credit insufficient balance: 开头
const 真实形状 = JSON.stringify({ error: { message: "credit insufficient balance: balance=111 required=222", type: "upstream_error", param: "", code: "insufficient_user_quota" } });
const 回 = (body: string, status: number) => new Response(body, { status, headers: { "content-type": "application/json" } });
const 正常 = JSON.stringify({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }] });
const 通知 = () => prisma.entNotice.findMany({ where: { dedupeKey: { startsWith: "ai-balance:" } } });
const T = 1_000_000_000;
let 管: string;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  await prisma.setting.deleteMany({ where: { key: { startsWith: "aiBalanceOutage:" } } });
  mocks.企业版 = true;
  mocks.库坏 = null;
  vi.stubEnv("LLM_API_KEY", 账户.apiKey);
  vi.stubEnv("LLM_BASE_URL", 账户.baseUrl);
  vi.stubEnv("LLM_MODEL", "m");
  vi.stubEnv("LLM_FALLBACK_MODEL", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const 人 = async (email: string, bizRole: string) => {
    const { id } = await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  管 = await 人("boss", "director"); // 系统管理员 = 总管理、不分线
  await 人("admin", "admin");
  await 人("sales", "sales");
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const 打桩 = (body: string, status: number) => vi.stubGlobal("fetch", vi.fn(async () => 回(body, status)));
const 错话 = (p: Promise<unknown>) => p.then(() => "没报错", (e: Error) => e.message);

describe("各出口", () => {
  it.each([[400, 正文], [400, 真实形状], [402, '{"error":{"message":"Insufficient Balance"}}'], [429, '{"error":{"code":"insufficient_quota"}}']])("上游 %i 余额不足：员工看到统一话，只系统管理员收一条", async (status, body) => {
    打桩(body, status);
    expect(await 错话(chatJSON("x"))).toBe(AI停用话);
    expect(await 错话(chatTextStream([{ role: "user", content: "x" }], {}, () => {}))).toBe(AI停用话);
    const 行 = await 通知();
    expect(行.map((r) => r.userId)).toEqual([管]);
    expect(行[0].title).toContain("余额不足");
    expect(行[0].body).toContain("充值");
  });

  it("背调联网搜索：同一句话、同一条通知；搜成过以后再断也不带出上游原文", async () => {
    打桩(正文, 400);
    expect(await 错话(企业通道(账户).搜索("r", "q"))).toBe(AI停用话);
    let 次 = 0;
    const 断 = async () => { 次++; if (次 === 1) return { results: [] }; const { 搜索出错 } = await import("@/lib/research/providers"); throw new 搜索出错(`GPT 搜索上游返回 400：${正文}`, 400); };
    const 道 = 企业通道(账户, process.env, { 搜索服务: { 名: "gpt", search: 断 } });
    await 道.搜索("r", "q");
    expect(await 错话(道.搜索("r", "q"))).toBe(AI停用话);
    expect(await 通知()).toHaveLength(1);
  });

  it("名片整理：照旧用规则，管理员收到通知", async () => {
    打桩(正文, 400);
    expect(await AI整理名片([{ i: 0, text: "x", 字号: 1, 位: "中", 面: 0, 联系方式: false }], [], { cfg: 账户 })).toBeNull();
    expect(await 通知()).toHaveLength(1);
  });

  it.each([
    "You exceeded your current quota. quota_metric: requests_per_minute. Please retry in 20s",
    "Allocated quota exceeded, please increase your quota limit",
    "Rate limit reached: quota exceeded",
    "TPM quota exceeded",
    "quota exceeded: limit 60 RPM",
    "concurrency quota exceeded",
    "并发额度不足，请稍后再试",
  ])("限流 429 不算余额不足：%s", async (message) => {
    打桩(JSON.stringify({ error: { message } }), 429);
    expect(await 错话(chatJSON("x"))).toContain("接口返回 429");
    expect(await 通知()).toHaveLength(0);
  });

  it.each([正文, '{"error":{"message":"Insufficient balance, rate limit does not apply"}}'])("429 明说没钱的照算，带限流字样也算：%s", async (body) => {
    expect(await 认余额不足(账户, 429, body, T)).toBe(AI停用话);
  });

  it("主模型 429、备用模型答成：不发；备用也没成：发一条", async () => {
    vi.stubEnv("LLM_FALLBACK_MODEL", "m2");
    let 备用成 = true;
    vi.stubGlobal("fetch", vi.fn(async (_u: string, o: RequestInit) => (备用成 && JSON.parse(String(o.body)).model === "m2" ? 回(正常, 200) : 回('{"error":{"code":"insufficient_quota"}}', 429))));
    expect(await 错话(chatJSON("x"))).toBe("没报错");
    expect(await 通知()).toHaveLength(0);
    备用成 = false;
    expect(await 错话(chatJSON("x"))).toBe(AI停用话);
    expect(await 通知()).toHaveLength(1);
  });

  it.each([
    ["非流式", () => chatJSON("x")],
    ["流式", () => chatTextStream([{ role: "user", content: "x" }], {}, () => {})],
    ["非流式长输出", () => chatJSON("x", { maxTokens: 8000 })],
  ])("主模型超时、备用回 400 余额不足（%s）：员工看到中文那句，不再降级重发", async (_名, 做) => {
    vi.stubEnv("LLM_FALLBACK_MODEL", "m2");
    const 发的: string[] = [];
    // 真的 fetch 超时抛的就是 DOMException，message 只读
    vi.stubGlobal("fetch", vi.fn(async (_u: string, o: RequestInit) => {
      发的.push(JSON.parse(String(o.body)).model);
      if (发的.at(-1) === "m2") return 回(真实形状, 400);
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    }));
    const e = await 做().then(() => null, (x: Error & { status?: number }) => x);
    expect(e?.message).toBe(AI停用话);
    expect(e?.name).toBe("Error");
    expect(e?.status).toBe(400);
    expect(发的.filter((m) => m === "m2")).toHaveLength(1);
    expect(发的.at(-1)).toBe("m2");
    expect(await 通知()).toHaveLength(1);
  });

  it("写库失败、写库卡住：照样回话，不说「已通知」，卡住最多等 2 秒", async () => {
    打桩(正文, 400);
    mocks.库坏 = () => Promise.reject(new Error("库锁住了"));
    expect(await 错话(chatJSON("x"))).toBe("AI 暂时用不了，请稍后再试");
    expect(await 认余额不足(账户, 400, 正文, T)).toBe("AI 暂时用不了，请稍后再试");
    mocks.库坏 = () => new Promise(() => {});
    vi.useFakeTimers();
    try {
      const 话 = 认余额不足(账户, 400, 正文, T);
      const 恢复 = 记AI恢复(账户, T);
      await vi.advanceTimersByTimeAsync(2_000);
      expect(await 话).toBe("AI 暂时用不了，请稍后再试");
      await 恢复;
    } finally {
      vi.useRealTimers();
      mocks.库坏 = null;
    }
  });

  it("普通 400、非企业版、设置页测试连接：话照旧，不发通知", async () => {
    打桩('{"error":{"message":"bad param"}}', 400);
    expect(await 错话(chatJSON("x"))).toContain("接口返回 400");
    打桩(正文, 400);
    const r = await testLlm(账户);
    expect(r.ok === false && r.error).toContain("接口返回 400");
    mocks.企业版 = false;
    expect(await 错话(chatJSON("x"))).toContain("接口返回 400");
    expect(await 通知()).toHaveLength(0);
  });

  it("chatJSON 成功会记恢复", async () => {
    await 认余额不足(账户, 400, 正文, T);
    打桩(正常, 200);
    await chatJSON("x");
    await 认余额不足(账户, 400, 正文, T + 静默毫秒);
    expect(await 通知()).toHaveLength(2);
  });
});

describe("同一次断供", () => {
  it("一直没恢复：隔多久都只一条；恢复后再断才有第二条", async () => {
    await 认余额不足(账户, 400, 正文, T);
    await 认余额不足(账户, 400, 正文, T + 100 * 静默毫秒);
    expect(await 通知()).toHaveLength(1);
    await 记AI恢复(账户, T + 101 * 静默毫秒);
    await 认余额不足(账户, 400, 正文, T + 102 * 静默毫秒);
    expect(await 通知()).toHaveLength(2);
  });

  it("余额见底时大小请求来回跳、断供前发出的请求晚到：不算新的一次", async () => {
    await 认余额不足(账户, 400, 正文, T);
    await 记AI恢复(账户, T + 1000);
    await 认余额不足(账户, 400, 正文, T + 2000);
    await 记AI恢复(账户, T + 1500);
    await 认余额不足(账户, 400, 正文, T + 5 * 静默毫秒);
    expect(await 通知()).toHaveLength(1);
  });

  it("同时撞上（首次、恢复后再断）都只多一条", async () => {
    const 齐撞 = (now: number) => Promise.all(Array.from({ length: 4 }, (_, i) => 认余额不足(账户, 400, 正文, now + i)));
    expect(await 齐撞(T)).toEqual(Array(4).fill(AI停用话));
    expect(await 通知()).toHaveLength(1);
    await 记AI恢复(账户, T + 1000);
    await 齐撞(T + 2 * 静默毫秒);
    expect(await 通知()).toHaveLength(2);
  });

  it("恢复后差 1 毫秒满 2 小时再断算同一次，满 2 小时算新的一次", async () => {
    expect(静默毫秒).toBe(2 * 60 * 60_000);
    for (const [隔, 条] of [[静默毫秒 - 1, 1], [静默毫秒, 2]] as const) {
      await prisma.setting.deleteMany({ where: { key: { startsWith: "aiBalanceOutage:" } } });
      await prisma.entNotice.deleteMany({});
      await 认余额不足(账户, 400, 正文, T);
      await 记AI恢复(账户, T + 1000);
      await 认余额不足(账户, 400, 正文, T + 隔);
      expect(await 通知(), `隔 ${隔}`).toHaveLength(条);
    }
  });

  it("勾了「不管设置」的系统管理员不收；只剩他时不说「已通知」", async () => {
    await prisma.entMember.update({ where: { userId: 管 }, data: { noSettings: true } });
    expect(await 认余额不足(账户, 400, 正文, T)).toBe("AI 暂时用不了，请稍后再试");
    expect(await 通知()).toHaveLength(0);
  });

  it("没有系统管理员：不说「已通知」", async () => {
    await prisma.entMember.deleteMany({ where: { userId: 管 } });
    expect(await 认余额不足(账户, 400, 正文, T)).toBe("AI 暂时用不了，请稍后再试");
  });
});
