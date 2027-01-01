/**
 * 企业版客户背调（2026-11-12）。全部桩掉外面：不连外网、不调真模型、不碰真库。
 *
 * 钉的是：
 *   1. 选通道：企业版正式环境接了 AI → 企业通道（模型、搜索都走设置 → AI 接入的中转站，默认 gpt-5.5，RESEARCH_* 可换）；
 *      没接 AI 说清去哪配、不退模拟；mock 照旧；不是企业版照旧「只在桌面端」；开发环境照旧模拟（CRM_RESEARCH_CHANNEL=ent 才试企业通道）
 *   2. 企业通道搜不了：第一次就失败 → 背调停（中文一句，按状态码分 没模型 / Key 不对 / 连不上），编排整次停、不出没搜索的报告；
 *      搜成过以后再失败只算这一次没搜到；中转站 200 但回应里没有 web_search_call、也没结果 = 没真搜（要搜过）；核验出错回 null（没核成）
 *   3. 谁能发起（服务端）：切换视图、看不到、同事的客户（只读）、只读管理员、公海、别人的客户 → 拒；负责人、系统管理员 → 行
 *   4. 次数和锁：每人每天 10 次（北京日，在跑的也算）；同一位客户同时只跑一次，锁带超时
 *   5. 存：跑完自动存进 EntCustomerResearch，不写跟进、不改客户；首页「存进客户」也写这张表
 *   6. 背调一次 的闸门顺序：只读的不跑也不占次数；超次 / 客户在跑直接拒；首页（不带客户）只查次数
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 北京时刻 } from "./helpers/beijing-date";
import { spawn, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 建组织, type 组织 } from "@/lib/project-core/org-core";

const 桩 = vi.hoisted(() => {
  const 库 = {
    customer: { findUnique: vi.fn(), update: vi.fn() },
    followUp: { create: vi.fn(), findFirst: vi.fn() },
    auditLog: { count: vi.fn(async (_q?: { where: { userId: string } }) => 0) },
    entCustomerResearch: { create: vi.fn(async () => ({ id: "r-1" })), findFirst: vi.fn() },
    entMember: { findUnique: vi.fn() },
  };
  return {
    库,
    切换视图: { v: false },
    同事的: { v: false },
    组织: { v: null as unknown },
    我: { v: { id: "s", name: "销售甲", role: "SALES" } as { id: string; name: string; role: string } },
    电话藏: { v: false },
    记用量: vi.fn(async () => {}),
    跑背调: vi.fn(),
    找公司: vi.fn(),
    背调开: { v: true },
  };
});

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/prisma", () => ({ prisma: 桩.库, defaultClient: 桩.库 }));
vi.mock("@/lib/enterprise/view-as", () => ({ 正在切换视图: async () => 桩.切换视图.v }));
vi.mock("@/lib/team-scope", () => ({ 同事的客户: async () => 桩.同事的.v, 只读话: async () => "这是同事的客户：只能看", 只读客户: async () => false }));
vi.mock("@/lib/enterprise/org", async (原) => ({ ...(await 原<object>()), 权限组织: async () => 桩.组织.v }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 桩.我.v, getCurrentUser: async () => 桩.我.v }));
vi.mock("@/lib/enterprise/field-perm", () => ({ 字段权限of: async () => (名: string) => (名 === "电话" && 桩.电话藏.v ? "藏" : "改") }));
vi.mock("@/lib/enterprise/coach-union-phone", () => ({ 兼教练可见号码: async () => null }));
vi.mock("@/lib/research/ent-switch", () => ({ 客户背调开着: async () => 桩.背调开.v, 设客户背调: async () => {}, 背调未开话: "背调未开启" }));
vi.mock("@/lib/ai-quota", () => ({ consumeUserAiQuota: () => null }));
vi.mock("@/lib/ai-usage", () => ({ recordAiUse: 桩.记用量 }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ brief: "户外照明出口", fields: { school: "公司", grade: "职位", major: "行业" } }) }));
vi.mock("@/lib/research/similar", () => ({ 老客户清单: async () => [] }));
vi.mock("@/lib/llm", () => ({ chatTools: vi.fn(), chatMessagesJSON: vi.fn() }));
vi.mock("@/lib/research/run", async (原) => ({ ...(await 原<object>()), 跑背调: 桩.跑背调 }));
vi.mock("@/lib/research/person", async (原) => ({ ...(await 原<object>()), 找公司: 桩.找公司 }));

import { 选通道, 背调有入口, 企业没接AI话 } from "@/lib/research/channel";
import { 企业通道, 背调停, 企业搜索话 } from "@/lib/research/ent-channel";
import { gpt搜索, 搜索出错, type 搜索服务 } from "@/lib/research/providers";
import { 每人每天背调上限, 占一次, 今天还剩, 锁客户, 客户在跑, 清空背调闸, 北京今天零点, 客户锁超时毫秒, 超次话 } from "@/lib/research/ent-limits";
import { 报告文本 } from "@/lib/research/report";
import { 收号码, 全文号码换尾号 } from "@/lib/research/full-text-mask";
import { 客户背调挡, 存企业背调, 最近企业背调, 校真实性, 能发起客户背调, 能首页背调, 背调权限话, type 企业上次背调 } from "@/lib/research/ent-store";
import { 只读角色话 } from "@/lib/enterprise/permissions";
import { 视图外部话 } from "@/lib/enterprise/view-as-words";
import { 初始状态, 归约 } from "@/lib/research/state";
import { 背调一次 } from "@/lib/research/stream";
import { 存背调到客户, 背调价目 } from "@/lib/research/actions";

const cfg = { baseUrl: "https://relay.example/v1/", apiKey: "test-key", model: "deepseek-v4-flash" };

function 组织of(): 组织 {
  const 们 = [
    { id: "dir", role: "ADMIN", bizRole: "director" },
    { id: "adm", role: "ADMIN", bizRole: "admin" },
    { id: "s", role: "SALES", bizRole: "sales" },
    { id: "s2", role: "SALES", bizRole: "sales" },
  ];
  return 建组织(
    [...们.map((m) => ({ id: m.id, role: m.role, active: true })), { id: "nobody", role: "SALES", active: true }],
    们.map((m) => ({ userId: m.id, deptId: null, bizRole: m.bizRole, line: null, managerId: null, dottedManagerId: null, noSettings: false })),
    [],
  );
}

const 跑完 = 归约(
  归约(初始状态({ name: "Lumora Trading GmbH" }), { type: "field", key: "country", value: "德国·汉堡", source: "https://lumora-trading.example/about" }),
  { type: "done", charge: 1, 不完整: false },
);

let 锁目录: string;
beforeEach(() => {
  // 跨进程锁（proc-lock）每个用例一个空目录，不碰真的锁
  锁目录 = fs.mkdtempSync(path.join(os.tmpdir(), "ent-research-locks-"));
  vi.stubEnv("CRM_LOCK_DIR", 锁目录);
  桩.电话藏.v = false;
  桩.背调开.v = true;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("CRM_RESEARCH_CHANNEL", "");
  vi.stubEnv("DESKTOP_LOCAL", "");
  清空背调闸();
  桩.切换视图.v = false;
  桩.同事的.v = false;
  桩.组织.v = 组织of();
  桩.我.v = { id: "s", name: "销售甲", role: "SALES" };
  桩.库.customer.findUnique.mockReset().mockResolvedValue({ id: "c1", name: "Lumora Trading GmbH", school: "Lumora Trading GmbH", salesOwnerId: "s", remark: null, phone: "", extra: null, contacts: [], pool: null });
  桩.库.customer.update.mockReset();
  桩.库.followUp.create.mockReset();
  桩.库.auditLog.count.mockReset().mockResolvedValue(0);
  桩.库.entCustomerResearch.create.mockReset().mockResolvedValue({ id: "r-1" });
  桩.记用量.mockReset();
  桩.找公司.mockReset();
  桩.跑背调.mockReset().mockImplementation(async () => ({ ok: true, 状态: 跑完, runId: "run-x", 材料: [] }));
});
afterEach(() => {
  fs.rmSync(锁目录, { recursive: true, force: true });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("选通道 / 入口", () => {
  it("企业版正式环境、接了 AI：企业通道，搜索 / 摘要 / 报告都是中转站那一个模型（不是 gpt、不是 Claude），RESEARCH_*_MODEL 不起作用", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const r = await 选通道(process.env, async () => cfg);
    if (!r.ok) throw new Error(r.error);
    expect(r.通道.名).toBe("企业");
    expect(r.通道.模型).toBe("deepseek-v4-flash");
    expect(r.通道.摘要模型).toBe("deepseek-v4-flash");
    expect(r.通道.模型调用).toBeUndefined(); // 分析走本机 llm.ts，同一个中转站
    vi.stubEnv("RESEARCH_REPORT_MODEL", "gpt-x");
    vi.stubEnv("RESEARCH_SUMMARY_MODEL", "gpt-y");
    const r2 = await 选通道(process.env, async () => cfg);
    expect(r2.ok && r2.通道.模型).toBe("deepseek-v4-flash");
    expect(r2.ok && r2.通道.摘要模型).toBe("deepseek-v4-flash");
  });

  it("企业版没接 AI：说清去设置 → AI 与录音点评，不退到模拟", async () => {
    vi.stubEnv("NODE_ENV", "production");
    expect(await 选通道(process.env, async () => null)).toEqual({ ok: false, error: 企业没接AI话 });
    expect(企业没接AI话).toContain("设置 → AI 与录音点评");
  });

  it("mock 照旧模拟；企业版开发环境默认模拟，CRM_RESEARCH_CHANNEL=ent 才试企业通道", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CRM_RESEARCH_CHANNEL", "mock");
    expect((await 选通道(process.env, async () => cfg)).ok && "模拟").toBe("模拟");
    vi.stubEnv("CRM_RESEARCH_CHANNEL", "");
    vi.stubEnv("NODE_ENV", "development");
    const 开发 = await 选通道(process.env, async () => cfg);
    expect(开发.ok && 开发.通道.名).toBe("模拟");
    vi.stubEnv("CRM_RESEARCH_CHANNEL", "ent");
    const 试 = await 选通道(process.env, async () => cfg);
    expect(试.ok && 试.通道.名).toBe("企业");
  });

  it("不是企业版的正式环境照旧：只在桌面端可用、入口不摆", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(await 选通道(process.env, async () => cfg)).toEqual({ ok: false, error: "背调目前只在桌面端可用" });
    expect(背调有入口(process.env, true)).toBe(false);
  });
});

describe("企业通道：搜索走中转站同一个模型，搜不了不静默、不换模型", () => {
  const 坏搜索 = (e: unknown): 搜索服务 => ({ 名: "gpt", search: async () => Promise.reject(e) });

  it.each([
    [new 搜索出错("401", 401), 企业搜索话.鉴权],
    [new 搜索出错("403", 403), 企业搜索话.鉴权],
    // 不是明确信号的一律按「连不上」停，不当成没模型、不静默跳过搜索
    [new 搜索出错("bad gateway", 502), 企业搜索话.连不上],
    [new 搜索出错("rate limit", 429), 企业搜索话.连不上],
    [new 搜索出错("timeout", 408), 企业搜索话.连不上],
    [new 搜索出错("too large", 413), 企业搜索话.连不上],
    [new 搜索出错("上游返回 400：bad request", 400), 企业搜索话.连不上],
    [new 搜索出错("GPT 搜索返回的不是 JSON", 502), 企业搜索话.连不上],
    [new TypeError("fetch failed"), 企业搜索话.连不上],
  ])("第一次就失败（%s）→ 背调停 + 中文一句", async (e, 话) => {
    const 通道 = 企业通道(cfg, { RESEARCH_SEARCH_MODEL: "gpt-5.5" }, { 搜索服务: 坏搜索(e) });
    const err = await 通道.搜索("r", "Lumora").catch((x) => x);
    expect(err).toBeInstanceOf(背调停);
    expect(err.message).toBe(话);
    expect(err.message).toContain("这次没出报告");
  });

  it.each([
    new 搜索出错("model not found", 404),
    new 搜索出错("GPT 回应里没有联网搜索（模型 deepseek-v4-flash）", 422),
    new 搜索出错("上游返回 400：tools not supported", 400),
  ])("明确信号（%s）→ 降级只读页：回空、标没联网，不换模型、不停；RESEARCH_SEARCH_MODEL 也不改它", async (e) => {
    const 通道 = 企业通道(cfg, { RESEARCH_SEARCH_MODEL: "gpt-5.5" }, { 搜索服务: 坏搜索(e) });
    expect(await 通道.搜索("r", "Lumora")).toEqual([]);
    expect(通道.没联网?.()).toBe(true);
  });

  it("搜成过以后再失败：原样抛（编排当这一次没搜到，换个说法再搜），不整次停", async () => {
    let n = 0;
    const 搜: 搜索服务 = { 名: "gpt", search: async () => (++n === 1 ? { results: [{ title: "t", url: "https://a.example", snippet: "s" }] } : Promise.reject(new 搜索出错("x", 500))) };
    const 通道 = 企业通道(cfg, {}, { 搜索服务: 搜 });
    expect(await 通道.搜索("r", "a")).toHaveLength(1);
    const err = await 通道.搜索("r", "b").catch((x) => x);
    expect(err).not.toBeInstanceOf(背调停);
  });

  it("真打中转站：/responses + web_search，只用设置里配的模型（RESEARCH_SEARCH_MODEL 不起作用）；Key 用设置里的", async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ output: [{ type: "web_search_call", status: "completed" }, { type: "message", content: [{ type: "output_text", text: "x", annotations: [{ type: "url_citation", url: "https://lumora-trading.example/about", title: "About" }] }] }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetch);
    await 企业通道(cfg, {}).搜索("r", "Lumora");
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://relay.example/v1/responses");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer test-key");
    const 体 = JSON.parse(String(init.body));
    expect(体.model).toBe("deepseek-v4-flash");
    expect(JSON.stringify(体.tools)).toContain("web_search");
    await 企业通道(cfg, { RESEARCH_SEARCH_MODEL: "gpt-search-x" }).搜索("r", "Lumora");
    expect(JSON.parse(String((fetch.mock.calls[1] as unknown as [string, RequestInit])[1].body)).model).toBe("deepseek-v4-flash");
  });

  it("要搜过：中转站 200 但没有 web_search_call、也没结果 = 没真搜，当没模型 → 降级只读页", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ output: [{ type: "message", content: [{ type: "output_text", text: "凭记忆答一段" }] }] }), { status: 200 })));
    await expect(gpt搜索({ baseUrl: "https://relay.example/v1", apiKey: "k", models: [] }, "gpt-5.5", undefined, { 要搜过: true }).search("x", {})).rejects.toMatchObject({ status: 422 });
    const 通道 = 企业通道(cfg, {});
    expect(await 通道.搜索("r", "x")).toEqual([]);
    expect(通道.没联网?.()).toBe(true);
    // 桌面端那一支（不带 要搜过）照旧：没结果就是没结果
    expect((await gpt搜索({ baseUrl: "https://relay.example/v1", apiKey: "k", models: [] }).search("x", {})).results).toEqual([]);
  });

  it("跟随设置里的模型而它不支持联网搜索：搜索步骤跳过（回空、后面不再试），只用读页；不整次停", async () => {
    const 搜 = vi.fn(async () => Promise.reject(new 搜索出错("no model", 404)));
    const 通道 = 企业通道(cfg, {}, { 搜索服务: { 名: "gpt", search: 搜 } });
    expect(await 通道.搜索("r", "a")).toEqual([]);
    expect(await 通道.搜索("r", "b")).toEqual([]);
    expect(搜).toHaveBeenCalledTimes(2); // 第一次搜的原样重试一次，之后不再碰
    expect(通道.没联网?.()).toBe(true);
    // 429 / 5xx 不是「模型不支持」：不跳过，整次停
    const 限流 = await 企业通道(cfg, {}, { 搜索服务: 坏搜索(new 搜索出错("rate limit", 429)) }).搜索("r", "a").catch((x) => x);
    expect(限流).toBeInstanceOf(背调停);
    // 鉴权 / 连不上不是「模型不支持」：照旧整次停
    const 错 = await 企业通道(cfg, {}, { 搜索服务: 坏搜索(new 搜索出错("401", 401)) }).搜索("r", "a").catch((x) => x);
    expect(错).toBeInstanceOf(背调停);
  });

  it("核验在本机跑，出错（服务器连不上外网）回 null = 没核成，不报错；读页走本机", async () => {
    const 读 = vi.fn(async (url: string) => ({ url, title: "", text: "", 截断了: false }));
    const 通道 = 企业通道(cfg, {}, { 核验: async () => Promise.reject(new TypeError("fetch failed")), 读页: 读 });
    expect(await 通道.核验({ runId: "r", 公司: "x" } as never)).toBeNull();
    await 通道.读页("r", "https://a.example");
    expect(读).toHaveBeenCalledWith("https://a.example", { signal: undefined });
  });

  it("编排：第一次搜就背调停（连不上）→ 整次停、交回那句话，不出报告", async () => {
    const { 跑背调: 真跑 } = await vi.importActual<typeof import("@/lib/research/run")>("@/lib/research/run");
    const 通道 = 企业通道(cfg, {}, { 搜索服务: 坏搜索(new 搜索出错("bad gateway", 502)) });
    const 模型 = {
      tools: vi.fn(async () => ({ toolCalls: [{ id: "c1", type: "function" as const, function: { name: "search_web", arguments: JSON.stringify({ query: "Lumora" }) } }], text: "先搜" })),
      json: vi.fn(async () => ({})),
    };
    const 事件: { type: string }[] = [];
    const r = await 真跑({ 公司: "Lumora Trading GmbH", b: { brief: "", fields: { school: "公司", grade: "职位", major: "行业" } } as never, 通道, 模型, 老客户: [], 发: (e) => 事件.push(e), runId: "r" });
    expect(r).toMatchObject({ ok: false, error: 企业搜索话.连不上 });
    expect(事件.some((e) => e.type === "done")).toBe(false);
  });
});

describe("谁能发起（ent-store.ts 客户背调挡）", () => {
  it("负责人本人、系统管理员能；别人的客户、只读管理员、没角色的不能（纯判定）", () => {
    const org = 组织of();
    const c = { salesOwnerId: "s", 在公海: false };
    expect(能发起客户背调({ id: "s", name: "" }, c, org)).toBe(true);
    expect(能发起客户背调({ id: "dir", name: "" }, c, org)).toBe(true);
    expect(能发起客户背调({ id: "s2", name: "" }, c, org)).toBe(false);
    expect(能发起客户背调({ id: "adm", name: "" }, c, org)).toBe(false);
    expect(能发起客户背调({ id: "nobody", name: "" }, c, org)).toBe(false);
    expect(能发起客户背调({ id: "s", name: "" }, { salesOwnerId: null, 在公海: true }, org)).toBe(false);
  });

  it("服务端按顺序挡：切换视图 → 看不到 → 同事的（只读）→ 只读管理员 → 公海 → 不能改", async () => {
    const me = { id: "s", name: "销售甲" };
    expect(await 客户背调挡(me, "c1")).toBeNull();
    桩.切换视图.v = true;
    expect(await 客户背调挡(me, "c1")).toBe(视图外部话);
    桩.切换视图.v = false;
    桩.库.customer.findUnique.mockResolvedValueOnce(null);
    expect(await 客户背调挡(me, "c1")).toBe(背调权限话.不在);
    桩.同事的.v = true;
    expect(await 客户背调挡(me, "c1")).toBe("这是同事的客户：只能看");
    桩.同事的.v = false;
    expect(await 客户背调挡({ id: "adm", name: "管理员" }, "c1")).toBe(只读角色话);
    桩.库.customer.findUnique.mockResolvedValueOnce({ id: "c1", salesOwnerId: null, pool: { customerId: "c1" } });
    expect(await 客户背调挡(me, "c1")).toBe(背调权限话.公海);
    expect(await 客户背调挡({ id: "s2", name: "销售乙" }, "c1")).toBe(背调权限话.不能改);
    expect(await 客户背调挡({ id: "dir", name: "总管理" }, "c1")).toBeNull();
  });
});

describe("每人每天 10 次、同一客户一把锁（ent-limits.ts）", () => {
  it("上限是常量 10；数的是今天（北京日）跑完的 ai_use/research", async () => {
    expect(每人每天背调上限).toBe(10);
    桩.库.auditLog.count.mockResolvedValue(3);
    const now = 北京时刻("2026-11-13 01:30").getTime(); // 北京 11-13 01:30
    const 零点 = 北京时刻("2026-11-13");
    expect(await 今天还剩("s", now)).toBe(7);
    expect(北京今天零点(now).toISOString()).toBe(零点.toISOString());
    expect(桩.库.auditLog.count).toHaveBeenCalledWith({ where: { userId: "s", action: "ai_use", entityId: "research", at: { gte: 零点 } } });
  });

  it("跑完 9 次：再占一次行；同时再点一次（在跑的也算）就超；放了以后又能占", async () => {
    桩.库.auditLog.count.mockResolvedValue(9);
    const a = await 占一次("s");
    expect(a.ok).toBe(true);
    expect(await 占一次("s")).toEqual({ ok: false, error: 超次话(10) });
    expect(await 今天还剩("s")).toBe(0);
    if (a.ok) a.放();
    expect((await 占一次("s")).ok).toBe(true);
  });

  it("跑完 10 次：不能再占；别人不受影响", async () => {
    桩.库.auditLog.count.mockImplementation(async (q?: { where: { userId: string } }) => (q?.where.userId === "s" ? 10 : 0));
    expect((await 占一次("s")).ok).toBe(false);
    expect((await 占一次("s2")).ok).toBe(true);
  });

  it("同一位客户同时只跑一次；自己另一个页面也挡；放了能再跑；锁超时自动作废，旧的放不掉新的", () => {
    const t0 = Date.now();
    const a = 锁客户("c1", { id: "s", name: "销售甲" }, t0);
    expect(a.ok).toBe(true);
    const b = 锁客户("c1", { id: "s2", name: "销售乙" }, t0 + 1000);
    expect(b).toMatchObject({ ok: false, error: "销售甲正在背调这位客户，等这次跑完再看结果，不用再发起" });
    expect(锁客户("c1", { id: "s", name: "销售甲" }, t0 + 1000)).toMatchObject({ ok: false, error: expect.stringContaining("你在另一个页面") });
    expect(锁客户("c2", { id: "s2", name: "销售乙" }, t0).ok).toBe(true);
    // 超时：当没有（锁文件超过 客户锁超时毫秒 没人摸）
    expect(客户在跑("c1", t0 + 客户锁超时毫秒 + 1000)).toBeNull();
    const c = 锁客户("c1", { id: "s2", name: "销售乙" }, t0 + 客户锁超时毫秒 + 2000);
    expect(c.ok).toBe(true);
    if (a.ok) a.放(); // 旧锁的放：不动新锁
    expect(客户在跑("c1", t0 + 客户锁超时毫秒 + 3000)?.userId).toBe("s2");
    if (c.ok) c.放();
    expect(客户在跑("c1", t0 + 客户锁超时毫秒 + 3000)).toBeNull();
  });

  describe("跨进程（c2 是 WORKERS=4）：锁在锁文件里，别的进程占着的这个进程也认", () => {
    const 孩子们: ChildProcess[] = [];
    afterEach(() => {
      for (const c of 孩子们.splice(0)) {
        try {
          if (c.pid) process.kill(c.pid);
        } catch {
          /* 已经没了 */
        }
      }
    });
    /** 模拟「另一个 worker 进程」：起一个真的子进程（只为有个活着的 pid），把它的名字写成锁文件的主人 */
    const 别的进程占着 = (锁名: string, 附: Record<string, unknown>) => {
      const c = spawn("sleep", ["60"], { stdio: "ignore" });
      孩子们.push(c);
      const 信息 = { pid: c.pid, 主机: os.hostname(), 实例: 2, 开始: new Date().toISOString(), 号: crypto.randomBytes(8).toString("hex"), 附 };
      fs.writeFileSync(path.join(锁目录, `${锁名}.lock`), JSON.stringify(信息));
      return c;
    };
    const 哈 = (x: string) => crypto.createHash("sha1").update(x).digest("hex").slice(0, 20);

    it("客户锁：另一个进程在跑这位客户 → 这个进程拒、看得到是谁；那个进程没了（崩了）→ 马上能再跑", () => {
      const c = 别的进程占着(`rc-${哈("c9")}`, { userId: "s2", userName: "销售乙", at: Date.now() });
      expect(客户在跑("c9")).toMatchObject({ userId: "s2", userName: "销售乙" });
      expect(锁客户("c9", { id: "s", name: "销售甲" })).toMatchObject({ ok: false, error: "销售乙正在背调这位客户，等这次跑完再看结果，不用再发起" });
      process.kill(c.pid!, "SIGKILL");
      return vi.waitFor(() => expect(锁客户("c9", { id: "s", name: "销售甲" }).ok).toBe(true), { timeout: 3000 });
    });

    it("每人每天：别的进程占着 9 个名额 → 这个进程只剩 1 次，占了就满；还剩也算别的进程的", async () => {
      for (let i = 0; i < 9; i++) 别的进程占着(`rs-${哈("s")}-${i}`, { userId: "s" });
      expect(await 今天还剩("s")).toBe(1);
      const a = await 占一次("s");
      expect(a.ok).toBe(true);
      expect(await 占一次("s")).toEqual({ ok: false, error: 超次话(10) });
      expect(await 今天还剩("s")).toBe(0);
      expect(await 今天还剩("s2")).toBe(10); // 别人不受影响
      if (a.ok) a.放();
      expect(await 今天还剩("s")).toBe(1);
    });

    it("同一个人同时占 10 次都占得到、第 11 次拒（名额锁各占各的，不会占到同一把）", async () => {
      const 占们 = await Promise.all(Array.from({ length: 11 }, () => 占一次("s")));
      expect(占们.filter((x) => x.ok)).toHaveLength(10);
      expect(占们.filter((x) => !x.ok)).toHaveLength(1);
    });
  });
});

describe("存（EntCustomerResearch）", () => {
  it("存一行：状态 JSON、报告正文、发起人、用量；不写跟进、不改客户", async () => {
    expect(await 存企业背调({ id: "s", name: "销售甲" }, "c1", 跑完, "企业")).toEqual({ id: "r-1" });
    const data = (桩.库.entCustomerResearch.create.mock.calls[0] as unknown as [{ data: Record<string, string> }])[0].data;
    expect(data).toMatchObject({ customerId: "c1", createdById: "s", createdByName: "销售甲" });
    expect(JSON.parse(data.state).目标.name).toBe("Lumora Trading GmbH");
    expect(data.report).toContain("Lumora Trading GmbH");
    expect(JSON.parse(data.usage)).toMatchObject({ 通道: "企业" });
    expect(桩.库.followUp.create).not.toHaveBeenCalled();
    expect(桩.库.customer.update).not.toHaveBeenCalled();
  });
});

describe("首页「存进客户」/ 价目（actions.ts，企业版）", () => {
  it("存进客户：写 EntCustomerResearch（存成 背调），不写跟进；不能编辑的拒", async () => {
    expect(await 存背调到客户("c1", 跑完)).toEqual({ ok: true, id: "c1", 存成: "背调" });
    expect(桩.库.entCustomerResearch.create).toHaveBeenCalledTimes(1);
    expect(桩.库.followUp.create).not.toHaveBeenCalled();
    桩.我.v = { id: "s2", name: "销售乙", role: "SALES" };
    expect(await 存背调到客户("c1", 跑完)).toEqual({ ok: false, error: 背调权限话.不能改 });
  });

  it("首页「名字 + 电话找公司 → 存进客户」：存档的 state / report 里都没有完整号码；读出历史行时电话藏着的角色再打码", async () => {
    const 人 = { 名: "Anna", 号: { 号: "+49 40 1234 5678", 国名: "德国", 类型: "固话", 有效: true }, tools: [], 选了: "Lumora Trading GmbH", 候选: [{ 公司: "Lumora Trading GmbH", 依据: "官网联系页写着 +49 40 1234 5678", 号码对上: true, 来源: { title: "t", url: "https://lumora.example/contact" } }] };
    await 存背调到客户("c1", { ...跑完, 人 });
    const data = (桩.库.entCustomerResearch.create.mock.calls[0] as unknown as [{ data: Record<string, string> }])[0].data;
    expect(data.state).not.toContain("40 1234 5678");
    expect(data.report).not.toContain("40 1234 5678");
    expect(data.report).toContain("尾号 5678");
    // 历史行（修复前存的完整号码）：电话藏着的角色读出来是打码的
    桩.库.entCustomerResearch.findFirst.mockResolvedValue({ id: "r-0", createdAt: new Date(), createdByName: "销售甲", state: JSON.stringify({ ...跑完, 人 }), usage: "{}" });
    桩.电话藏.v = true;
    const 读 = (await 最近企业背调(undefined, "c1")) as 企业上次背调 | null;
    expect(读?.状态.人?.号.号).not.toBe("+49 40 1234 5678");
    expect(读?.状态.人?.号.号).toContain("****");
    expect(读?.状态.人?.候选?.[0].依据).not.toContain("40 1234 5678");
  });

  it("r4：号码散在总结、联系人、事实句、英文信、步骤结论、风险排查里——存档与读出 / 复制文本都没有完整号码；工商号、税号、邮编、日期原样", async () => {
    const 号们 = ["13812345678", "+86 138 1234 5678", "86-139-8765-4321", "021-61234567", "(010)87654321", "+49 170 9876 5432", "400-820-1234", "021 5888 1234", "0755-8888 1234", "(021) 5888-1234", "86 21 5888 1234", "008613800138000", "0049 40 12345678", "+1.415.555.0100", "1380 013 8000", "１３８００１３８０００", "电话 02158881234", "Tel (415) 555-0100", "电话 020 7946 0958", "Tel 415 555 0100", "(+86) 138 0013 8000"];
    const 脏 = {
      ...跑完,
      stages: { ...跑完.stages, basics: { ...跑完.stages.basics, status: "done", summary: `总结：官网写 ${号们[0]}，前台 ${号们[3]}`, thought: `想：${号们[1]}`, tools: [] } },
      联系人: [{ 名: "王总", 职: "采购", 电话: 号们[2], 依据: `名片 ${号们[4]}` }],
      开发信: { 主题: "Hello", 正文: `Please call me at ${号们[5]} or ${号们[6]}. Reg 91310000MA1K12345X, VAT DE123456789, zip 200120, since 2015-04-01, amount 13800000000000.` },
      tags: [{ tone: "risk", level: "mid", text: `风险排查：法人电话 ${号们[0]} 被多家公司使用；注册号 310000000123456` }],
      approach: [`先打 ${号们[3]}`, `补充：${号们.slice(7).join("；")}`, "https://wa.me/8613800138000", "见 https://x.com/c?tel=13800138000"],
      真实性: { 项: [{ key: "registry", 灯: "green", 态: "已核", 事实: `库：存续，成立 2015-04-01，邮编 200120，联系 ${号们[1]}，UTC+8 2024-01-01，同比 +3.2 (2022-2023)，坐标 +31.2304 121.4737，IBAN DE89 3704 0044 0532 0130 00，订单 SO-02158881234，账号 6222 0212 3456 7890，对公 1001 0212 3456 7890 123，身份证 1101 0119 9003 0712 34` }], 总灯: "green", 总字: "x" },
    } as never;
    await 存背调到客户("c1", 脏);
    const data = (桩.库.entCustomerResearch.create.mock.calls[0] as unknown as [{ data: Record<string, string> }])[0].data;
    const 没号 = (t: string) => { for (const n of 号们.slice(0, 7)) { expect(t).not.toContain(n); const 段 = n.split(/[^\d]+/).filter(Boolean); expect(t).not.toContain(段.slice(-2).join(" ")); expect(t).not.toContain(段.slice(-2).join("-")); } expect(t).not.toMatch(/1[3-9]\d{9}(?!\d)/); expect(t.replace(/\d{4}-\d{2}-\d{2}|\d{13,}|[A-Za-z]\w*\d{9,}|\d{6}(?!\d)|尾号 \d{4}|UTC\+8 2024-01-01|[+]3\.2 \(2022-2023\)|[+]31\.2304 121\.4737|DE89 3704 0044 0532 0130 00|SO-02158881234|2015-04-01|6222 0212 3456 7890|1001 0212 3456 7890 123|1101 0119 9003 0712 34/g, "")).not.toMatch(/(?<![\dA-Za-z])\+?\d(?:[\s().-]?\d){6,}(?!\d)/); };
    没号(data.state);
    没号(data.report);
    for (const 保 of ["91310000MA1K12345X", "DE123456789", "200120", "2015-04-01", "310000000123456", "13800000000000", "UTC+8 2024-01-01", "同比 +3.2 (2022-2023)", "坐标 +31.2304 121.4737", "IBAN DE89 3704 0044 0532 0130 00", "订单 SO-02158881234", "账号 6222 0212 3456 7890", "1001 0212 3456 7890 123", "1101 0119 9003 0712 34"]) {
      expect(data.state).toContain(保);
      expect(data.report).toContain(保);
    }
    expect(data.report).toContain("尾号 5678");
    桩.库.entCustomerResearch.findFirst.mockResolvedValue({ id: "r-0", createdAt: new Date(), createdByName: "销售甲", state: JSON.stringify(脏), usage: "{}" });
    const 读 = (await 最近企业背调(undefined, "c1")) as 企业上次背调 | null;
    没号(JSON.stringify(读?.状态));
    没号(报告文本(读!.状态));
    expect(JSON.stringify(读?.状态)).toContain("91310000MA1K12345X");
  });

  it("r6：座机 / 号码被模型丢了「电话」二字也不漏（已知号码表）；UTC +8、年份区间、坐标、IBAN 在各种改写形状里原样保留", async () => {
    const 号 = "07558881234";
    const 人 = { 名: "Anna", 号: { 号: "0755 8888 1234", 本国: "0755 8888 1234", 本体: 号, 国名: "中国", 类型: "固话", 有效: true }, tools: [{ type: "tool", stage: "person", id: "p1", kind: "search", label: `搜索「"${号}" 公司」`, status: "done", result: "3 条", sources: [{ title: `联系我们 ${号}`, url: "https://a.example" }] }], 选了: "Lumora Trading GmbH", 候选: [{ 公司: "Lumora Trading GmbH", 依据: `官网页脚电话 ${号}`, 号码对上: true, 来源: { title: "t", url: "https://lumora.example/contact" } }] };
    const 保们 = ["UTC +8 2024-01-01", "UTC+8，2024-01-01", "| 同比 +3.2 (2022-2023) |", "坐标：+31.2304, 121.4737", "IBAN：DE89 3704 0044 0532 0130 00", "| IBAN | DE89 3704 0044 0532 0130 00 |", "公开联系方式：同比 +3.2 (2022-2023)，+12 (2022-2023)", "账号 6222 0212 3456 7890"];
    const 脏 = { ...跑完, stages: { ...跑完.stages, basics: { ...跑完.stages.basics, status: "done", summary: `公开联系方式：${号}；${保们.join("；")}`, tools: [] } }, 人, approach: [`先打 ${号}`, `「${号}」`, "号码 0755-8888-1234", ...保们] } as never;
    await 存背调到客户("c1", 脏);
    const data = (桩.库.entCustomerResearch.create.mock.calls[0] as unknown as [{ data: Record<string, string> }])[0].data;
    for (const t of [data.state, data.report]) {
      expect(t).not.toContain(号);
      expect(t).not.toContain("8888 1234");
      expect(t).not.toContain("8888-1234");
      expect(t).toContain("尾号 1234");
      for (const 保 of 保们) expect(t).toContain(保.replace(/"/g, '\\"'));
    }
    // 读出：历史行里电话词被丢掉的号，只要有输入的号 / 依据做出处也换掉
    桩.库.entCustomerResearch.findFirst.mockResolvedValue({ id: "r-0", createdAt: new Date(), createdByName: "销售甲", state: JSON.stringify(脏), usage: "{}" });
    const 读 = (await 最近企业背调(undefined, "c1")) as 企业上次背调 | null;
    expect(JSON.stringify(读?.状态)).not.toContain(号);
    for (const 保 of 保们) expect(报告文本(读!.状态)).toContain(保);
  });

  it("全角括号座机：「Tel：（021）58881234」「电话：（0755）8888 1234」照遮成尾号，括号外的全角括号文字不动；已知号码表也收得到", () => {
    const 句 = "Tel：（021）58881234；电话：（0755）8888 1234；（注）成立于 2015 年（2022-2023 同比 +3.2）";
    const 出 = 全文号码换尾号(句);
    expect(出).not.toContain("58881234");
    expect(出).not.toContain("8888 1234");
    expect(出).toContain("尾号 1234");
    expect(出).toContain("（注）");
    expect(出).toContain("（2022-2023 同比 +3.2）");
    expect(收号码(["Tel：（021）58881234"])).toContain("02158881234");
  });

  it("Z12 格内独有号码：8 位连写号码只在「公开联系方式」格、搜索 / 读页原文里没有，存档和读出都遮成尾号", async () => {
    const 号 = "55512345"; // 编造
    const 脏 = { ...跑完, fields: { ...跑完.fields, contact: { value: `前台 ${号}，邮箱 a@x.example` } }, stages: { ...跑完.stages, basics: { ...跑完.stages.basics, status: "done", summary: `公开联系方式：${号}`, tools: [] } }, approach: [`先打 ${号}`] } as never;
    await 存背调到客户("c1", 脏);
    const data = (桩.库.entCustomerResearch.create.mock.calls[0] as unknown as [{ data: Record<string, string> }])[0].data;
    for (const t of [data.state, data.report]) {
      expect(t).not.toContain(号);
      expect(t).toContain("尾号 2345");
    }
    桩.库.entCustomerResearch.findFirst.mockResolvedValue({ id: "r-0", createdAt: new Date(), createdByName: "销售甲", state: JSON.stringify(脏), usage: "{}" });
    const 读 = (await 最近企业背调(undefined, "c1")) as 企业上次背调 | null;
    expect(JSON.stringify(读?.状态)).not.toContain(号);
    expect(报告文本(读!.状态)).not.toContain(号);
  });

  it("Z12 格内空格隔开的两个 8 位号码：各自单独进号码表，在报告别处单独出现时都遮成尾号", async () => {
    const 甲 = "55512345";
    const 乙 = "55512346"; // 编造
    const 脏 = { ...跑完, fields: { ...跑完.fields, contact: { value: `前台 ${甲} ${乙}` } }, stages: { ...跑完.stages, basics: { ...跑完.stages.basics, status: "done", summary: `先打 ${甲}，再打 ${乙}`, tools: [] } }, approach: [`备用 ${乙}`] } as never;
    await 存背调到客户("c1", 脏);
    const data = (桩.库.entCustomerResearch.create.mock.calls[0] as unknown as [{ data: Record<string, string> }])[0].data;
    for (const t of [data.state, data.report]) {
      expect(t).not.toContain(甲);
      expect(t).not.toContain(乙);
      expect(t).toContain("尾号 2345");
      expect(t).toContain("尾号 2346");
    }
  });

  it("Z12 格内的 8 位日期、金额不当号码：号码照遮，日期 / 金额原样留", async () => {
    const 号 = "55512345"; // 编造
    const 脏 = { ...跑完, fields: { ...跑完.fields, contact: { value: `前台 ${号}；成立 20261129；注册资本 12345678元；年营收 USD 87654321` } }, stages: { ...跑完.stages, basics: { ...跑完.stages.basics, status: "done", summary: `日期 20261129，注册资本 12345678元，年营收 USD 87654321`, tools: [] } } } as never;
    await 存背调到客户("c1", 脏);
    const data = (桩.库.entCustomerResearch.create.mock.calls[0] as unknown as [{ data: Record<string, string> }])[0].data;
    for (const t of [data.state, data.report]) {
      expect(t).not.toContain(号);
      expect(t).toContain("尾号 2345");
      expect(t).toContain("20261129");
      expect(t).toContain("12345678元");
      expect(t).toContain("87654321");
    }
  });

  it("Z12 格内号码后跟称呼 / 地名 / 个人 / 询价前缀：不当金额，4 个原号都遮成尾号", async () => {
    const 号们 = ["55512345", "55512346", "55512347", "55512348"]; // 编造
    const 脏 = { ...跑完, fields: { ...跑完.fields, contact: { value: "询价：55512345；55512346 万经理；55512347 台州办；55512348 个人" } }, stages: { ...跑完.stages, basics: { ...跑完.stages.basics, status: "done", summary: "询价 55512345，万经理 55512346，台州办 55512347，个人 55512348", tools: [] } } } as never;
    await 存背调到客户("c1", 脏);
    const data = (桩.库.entCustomerResearch.create.mock.calls[0] as unknown as [{ data: Record<string, string> }])[0].data;
    for (const t of [data.state, data.report]) {
      for (const 号 of 号们) expect(t).not.toContain(号);
      for (const 尾 of ["2345", "2346", "2347", "2348"]) expect(t).toContain(`尾号 ${尾}`);
    }
  });

  it("Z12 格内号码后跟英文 unit 地址 / 空格后的单字单位：不当金额 / 数量，4 个原号都遮成尾号", async () => {
    const 号们 = ["55512349", "55512350", "55512351", "55512352"]; // 编造
    const 脏 = { ...跑完, fields: { ...跑完.fields, contact: { value: "55512349 unit 3, L；55512350 Unit 3；55512351 元先生；55512352 万 先生" } }, stages: { ...跑完.stages, basics: { ...跑完.stages.basics, status: "done", summary: "55512349 unit 3, L，55512350 Unit 3，55512351 元先生，55512352 万 先生", tools: [] } } } as never;
    await 存背调到客户("c1", 脏);
    const data = (桩.库.entCustomerResearch.create.mock.calls[0] as unknown as [{ data: Record<string, string> }])[0].data;
    for (const t of [data.state, data.report]) {
      for (const 号 of 号们) expect(t).not.toContain(号);
      for (const 尾 of ["2349", "2350", "2351", "2352"]) expect(t).toContain(`尾号 ${尾}`);
    }
  });

  it("Z12 fields 某格 value 为数字 / 对象（历史存档）：读出不抛错", async () => {
    const 脏 = { ...跑完, fields: { ...跑完.fields, contact: { value: 12345678 }, other: { value: { a: 1 } } } } as never;
    桩.库.entCustomerResearch.findFirst.mockResolvedValue({ id: "r-0", createdAt: new Date(), createdByName: "销售甲", state: JSON.stringify(脏), usage: "{}" });
    await expect(最近企业背调(undefined, "c1")).resolves.toBeTruthy();
  });

  it("r6：校真实性里 phone / person 项的事实只按号码形状换，UTC +8 日期、年份区间、坐标、IBAN 不被改成尾号", () => {
    const 事实 = "尾号用 Tel 415 555 0100；UTC +8 2024-01-01；同比 +3.2 (2022-2023)；坐标：+31.2304, 121.4737；IBAN：DE89 3704 0044 0532 0130 00";
    const 存 = 校真实性({ 项: [{ key: "phone", 灯: "green", 态: "已核", 事实 }], 总灯: "green", 总字: "x" } as never);
    expect(存!.项[0].事实).toBe("尾号用 Tel 尾号 0100；UTC +8 2024-01-01；同比 +3.2 (2022-2023)；坐标：+31.2304, 121.4737；IBAN：DE89 3704 0044 0532 0130 00");
  });

  it("r7：已知号码表不误收日期 / 年份区间 / 后跟冒号的时间 / 短数字 / recall 这类词，全文里的日期和年份区间原样保留；真号照收", () => {
    for (const 句 of ["联系人更新于 20241201", "联系我们 | 版权 2015-2024", "电话 2024-12-01 10:30", "Phone sales 12345678 units", "recall 1234567"]) expect(收号码([句])).toEqual([]);
    expect(收号码(["联系电话 021 5888 1234", "Tel: 415 555 0100"])).toEqual(["02158881234", "4155550100"]);
    const 文 = "成立于 2024-12-01，会议 2024-2025，注册资本 12345678 元，2015-2024 年营收";
    const 表 = 收号码(["联系人更新于 20241201", "联系我们 | 版权 2015-2024", "电话 2024-12-01 10:30", "Phone sales 12345678 units", "recall 1234567"]);
    const 出 = 全文号码换尾号(文, 表);
    expect(出).toBe(文);
    expect(出).toContain("2024-12-01");
    expect(出).toContain("2015-2024");
  });

  it("r8：Telephone / Telefon / 联系人 恢复能认；8 位连写真号（词后只有空格 冒号 点 # No. 号码）收，夹别的词不收", async () => {
    const { 串换尾号 } = await import("@/lib/research/full-text-mask");
    expect(串换尾号("Telephone: 02158881234")).toBe("Telephone: 尾号 1234");
    expect(串换尾号("Telefon: 02158881234")).toBe("Telefon: 尾号 1234");
    expect(串换尾号("联系人：02158881234")).toBe("联系人：尾号 1234");
    expect(收号码(["Telephone: 2123 4567", "Telephone 2123 4567", "Telefon: 2123 4567", "联系人：5888 1234"])).toEqual(["21234567", "58881234"]);
    for (const 句 of ["联系人更新于 20241201", "联系人 王总 2024", "Telegram 12345678", "recall 1234567", "Phone sales 12345678 units"]) expect(收号码([句])).toEqual([]);
    for (const [句, 号] of [["电话 58881234", "58881234"], ["联系电话58881234", "58881234"], ["联系方式：58881234", "58881234"], ["phone:58881234 (总机)", "58881234"], ["Tel: 21234567", "21234567"], ["Tel 91234567", "91234567"], ["Phone No. 21234567", "21234567"]]) expect(收号码([句])).toEqual([号]);
    expect(收号码(["电话 公司总机 12345678", "Tel sales 12345678", "Phone: sales 12345678"])).toEqual([]);
  });

  it("校真实性：只替换 phone / person 项里的号码；工商号、税号、日期原样保留", () => {
    const 项 = (key: string, 事实: string) => ({ key, 灯: "green", 态: "已核", 事实 });
    const 存 = 校真实性({ 项: [项("registry", "库：Lumora，12345678，存续，2015-04-01 成立，邮编 20095"), 项("vat", "DE123456789：有效"), 项("phone", "+49 40 1234 5678：德国固话"), 项("person", "号码 +49 170 9876 5432 对不上")], 总灯: "green", 总字: "x" } as never);
    const 事实们 = 存!.项.map((x) => x.事实);
    expect(事实们[0]).toBe("库：Lumora，12345678，存续，2015-04-01 成立，邮编 20095");
    expect(事实们[1]).toBe("DE123456789：有效");
    expect(事实们[2]).toBe("尾号 5678：德国固话");
    expect(事实们[3]).toBe("号码 尾号 5432 对不上");
  });

  it("存进客户：真实性不信浏览器交的——总灯按项重算、完整号码换尾号、形状不对的项丢掉、链接只留 http(s)", async () => {
    const 假 = {
      项: [
        { key: "phone", 灯: "green", 态: "已核", 事实: "+49 40 1234 5678：德国固话" },
        { key: "domain", 灯: "yellow", 态: "已核", 事实: "域名新", 链接: [{ title: "x", url: "javascript:alert(1)" }, { title: "ok", url: "https://rdap.example/x" }] },
        { key: "不存在", 灯: "green", 态: "已核", 事实: "x" },
        { key: "site", 灯: "亮绿", 态: "已核", 事实: "x" },
      ],
      总灯: "green",
      总字: "核得上，没发现问题",
    };
    await 存背调到客户("c1", { ...跑完, 真实性: 假 });
    const data = (桩.库.entCustomerResearch.create.mock.calls[0] as unknown as [{ data: Record<string, string> }])[0].data;
    const 存 = JSON.parse(data.state).真实性;
    expect(存.项.map((x: { key: string }) => x.key)).toEqual(["phone", "domain"]);
    expect(存.总灯).toBe("yellow"); // 一项黄、能核的一半以上 → 基本可信有 1 处要留意，不是浏览器说的绿
    expect(存.总字).toContain("要留意");
    expect(存.项[0].事实).toBe("尾号 5678：德国固话");
    expect(存.项[1].链接).toEqual([{ title: "ok", url: "https://rdap.example/x" }]);
    expect(data.state).not.toContain("1234 5678");
    expect(data.report).not.toContain("1234 5678");
  });

  it("价目：一次 1 次，还剩今天的次数，带每日上限（确认那句话用）", async () => {
    vi.stubEnv("CRM_RESEARCH_CHANNEL", "mock");
    桩.库.auditLog.count.mockResolvedValue(4);
    expect(await 背调价目()).toEqual({ 可用: true, 扣次: 1, 还剩: 6, 模拟: true, 每日上限: 10 });
  });
});

describe("背调一次（stream.ts）的闸门", () => {
  const 收 = () => {
    const 发: unknown[] = [];
    return { 发, send: (x: unknown) => 发.push(x) };
  };
  beforeEach(() => vi.stubEnv("CRM_RESEARCH_CHANNEL", "mock"));

  it("客户页发起、能编辑：跑完自动存进 EntCustomerResearch、答案带 存了；记 AI 用量；不写跟进", async () => {
    const r = await 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal);
    if (!r.ok) throw new Error(r.error);
    expect((r.answer as { 存了?: unknown }).存了).toEqual({ id: "r-1", customerId: "c1" });
    expect(桩.记用量).toHaveBeenCalledTimes(1);
    expect(桩.库.entCustomerResearch.create).toHaveBeenCalledTimes(1);
    expect(桩.库.followUp.create).not.toHaveBeenCalled();
    expect(客户在跑("c1")).toBeNull(); // 跑完放锁
  });

  it("跑到一半客户进了公海：存不进去、不写背调表，但照「停下也记 1 次」记 1 次用量；回固定码和说清「没存、照常算 1 次」那句", async () => {
    // 开头那次挡判：客户还在负责人名下；跑完收尾再判：已进公海
    桩.跑背调.mockImplementation(async () => {
      桩.库.customer.findUnique.mockResolvedValue({ id: "c1", salesOwnerId: null, pool: { customerId: "c1" } });
      return { ok: true, 状态: 跑完, runId: "run-x", 材料: [] };
    });
    const r = await 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error).toBe("这次背调跑完时客户的情况变了（已进公海或你不能再改它），结果没存，这次照常算 1 次");
      expect(r.code).toBe("research-final-blocked");
    }
    expect(桩.记用量).toHaveBeenCalledTimes(1);
    expect(桩.库.entCustomerResearch.create).not.toHaveBeenCalled();
    expect(客户在跑("c1")).toBeNull();
  });

  it("总开关「客户背调」关着：客户页和首页发起都直接挡「背调未开启」，不占次数、不记用量、不跑", async () => {
    桩.背调开.v = false;
    for (const body of [{ company: "Lumora Trading GmbH", customerId: "c1" }, { company: "Lumora Trading GmbH" }]) {
      const r = await 背调一次(body, 收().send, new AbortController().signal);
      expect(r).toEqual({ ok: false, error: "背调未开启", code: "research-off" });
    }
    // 找人（只有号码、没公司）也走同一道开关：关着时被拒、不调搜索、不记用量
    const 找 = await 背调一次({ company: undefined, person: { name: "Anna Beispiel", phone: "+49 40 0000 0000" } }, 收().send, new AbortController().signal);
    expect(找).toEqual({ ok: false, error: "背调未开启", code: "research-off" });
    expect(桩.找公司).not.toHaveBeenCalled();
    expect(桩.跑背调).not.toHaveBeenCalled();
    expect(桩.记用量).not.toHaveBeenCalled();
  });

  it("总开关关着：背调价目回「不可用」、存背调到客户被拒、不写库；开了照常", async () => {
    桩.背调开.v = false;
    expect(await 背调价目()).toEqual({ 可用: false, 原因: "背调未开启" });
    expect(await 存背调到客户("c1", 跑完)).toEqual({ ok: false, error: "背调未开启" });
    expect(桩.库.entCustomerResearch.create).not.toHaveBeenCalled();
    桩.背调开.v = true;
    expect((await 背调价目()).可用).toBe(true);
  });

  it("只读管理员 / 切换视图：不跑、不占次数", async () => {
    桩.我.v = { id: "adm", name: "管理员", role: "ADMIN" };
    expect(await 背调一次({ company: "x co", customerId: "c1" }, 收().send, new AbortController().signal)).toEqual({ ok: false, error: 只读角色话 });
    桩.我.v = { id: "s", name: "销售甲", role: "SALES" };
    桩.切换视图.v = true;
    expect(await 背调一次({ company: "x co", customerId: "c1" }, 收().send, new AbortController().signal)).toEqual({ ok: false, error: 视图外部话 });
    expect(桩.跑背调).not.toHaveBeenCalled();
    expect(桩.库.auditLog.count).not.toHaveBeenCalled();
  });

  it("这位客户有人在跑：第二个人直接拒；跑完放锁、也放掉占的次数", async () => {
    let 放行!: () => void;
    桩.跑背调.mockImplementationOnce(() => new Promise((ok) => (放行 = () => ok({ ok: true, 状态: 跑完, runId: "r", 材料: [] }))));
    const 第一 = 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal);
    await vi.waitFor(() => expect(桩.跑背调).toHaveBeenCalled());
    桩.我.v = { id: "dir", name: "总管理", role: "ADMIN" };
    expect(await 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal)).toEqual({ ok: false, error: "销售甲正在背调这位客户，等这次跑完再看结果，不用再发起" });
    expect(await 今天还剩("dir")).toBe(10); // 被锁挡的那次没占
    放行();
    expect((await 第一).ok).toBe(true);
    expect(客户在跑("c1")).toBeNull();
    expect(await 今天还剩("s")).toBe(10);
  });

  it("今天 10 次用完：客户页、首页都拒，不跑", async () => {
    桩.库.auditLog.count.mockResolvedValue(10);
    expect(await 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal)).toEqual({ ok: false, error: 超次话(10) });
    expect(await 背调一次({ company: "Lumora Trading GmbH" }, 收().send, new AbortController().signal)).toEqual({ ok: false, error: 超次话(10) });
    expect(桩.跑背调).not.toHaveBeenCalled();
  });

  it("客户页：按弹窗里人确认的公司名查（客户资料上是别的名字也一样），存下这次用的公司名；客户名当联系人", async () => {
    const r = await 背调一次({ company: "Lumora Holding AG", customerId: "c1" }, 收().send, new AbortController().signal);
    expect(r.ok).toBe(true);
    const 入参 = (桩.跑背调.mock.calls[0] as unknown as [{ 公司: string; 联系人?: string }])[0];
    expect(入参.公司).toBe("Lumora Holding AG");
    expect(入参.联系人).toBe("Lumora Trading GmbH"); // 桩里客户名就是原公司名：和这次的不一样，当联系人带上
    const data = (桩.库.entCustomerResearch.create.mock.calls[0] as unknown as [{ data: Record<string, string> }])[0].data;
    expect(JSON.parse(data.usage).公司).toBe("Lumora Holding AG");
    expect(桩.库.customer.update).not.toHaveBeenCalled();
  });

  it("客户资料没有公司、只有人名（原来要先找公司）：企业版按弹窗填的公司直接查，不走找公司", async () => {
    桩.库.customer.findUnique.mockResolvedValue({ id: "c1", name: "Anna Beispiel", school: null, salesOwnerId: "s", remark: null, phone: "+49 40 0000 0000", extra: null, contacts: [], pool: null });
    const r = await 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal);
    expect(r.ok).toBe(true);
    expect(桩.找公司).not.toHaveBeenCalled();
    expect(桩.记用量).toHaveBeenCalledTimes(1);
  });

  it("首页找公司 + 点选接着背调：整次只记 1 次用量（找公司那一下不记）", async () => {
    桩.找公司.mockResolvedValue({ ok: true, 候选: [], runId: "run-p", 材料: [] });
    const 找 = await 背调一次({ company: undefined, person: { name: "Anna Beispiel", phone: "+49 40 0000 0000" } }, 收().send, new AbortController().signal);
    expect(找.ok).toBe(true);
    expect(桩.记用量).not.toHaveBeenCalled();
    await 背调一次({ company: "Lumora Trading GmbH" }, 收().send, new AbortController().signal);
    expect(桩.记用量).toHaveBeenCalledTimes(1);
    // 不是企业版照旧：找公司也记
    vi.stubEnv("CRM_ENTERPRISE", "");
    await 背调一次({ company: undefined, person: { name: "Anna Beispiel", phone: "+49 40 0000 0000" } }, 收().send, new AbortController().signal);
    expect(桩.记用量).toHaveBeenCalledTimes(2);
  });

  it("首页（不带客户）：只查登录 + 次数，不问客户权限、不自动存", async () => {
    桩.切换视图.v = true; // 首页查公司不看客户权限
    const r = await 背调一次({ company: "Lumora Trading GmbH" }, 收().send, new AbortController().signal);
    expect(r.ok).toBe(true);
    expect(桩.库.entCustomerResearch.create).not.toHaveBeenCalled();
  });

  it("外发：客户的主联系人电话 / WhatsApp 交去核；发起人的电话字段是「藏」时一个号码都不交", async () => {
    桩.库.customer.findUnique.mockResolvedValue({ id: "c1", name: "Anna", school: "Lumora Trading GmbH", salesOwnerId: "s", remark: null, phone: "", extra: { whatsapp: "+49 170 9876 5432" }, contacts: [{ phone: "+49 40 1234 5678", contactMethods: [] }], pool: null });
    await 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal);
    expect((桩.跑背调.mock.calls[0] as unknown as [{ 线索: { 电话: string[] } }])[0].线索.电话).toEqual(["+49 40 1234 5678", "+49 170 9876 5432"]);
    桩.跑背调.mockClear();
    桩.电话藏.v = true;
    await 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal);
    expect((桩.跑背调.mock.calls[0] as unknown as [{ 线索: { 电话: string[] } }])[0].线索.电话).toEqual([]);
  });

  it("停下：开始以后停了、一条材料没有、服务器没退 → 也记 1 次；服务器退了的、开头就出错的不记", async () => {
    桩.跑背调.mockResolvedValueOnce({ ok: false, error: "已停止", 退了: false, 花过: true });
    expect(await 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal)).toEqual({ ok: false, error: "已停止" });
    expect(桩.记用量).toHaveBeenCalledTimes(1);
    桩.跑背调.mockResolvedValueOnce({ ok: false, error: "已停止，这次不扣次数", 退了: true, 花过: true });
    await 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal);
    桩.跑背调.mockResolvedValueOnce({ ok: false, error: "连不上", 退了: false });
    await 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal);
    expect(桩.记用量).toHaveBeenCalledTimes(1);
  });

  it("客户端中途断开（AbortSignal 已触发、编排抛错或只回 取消）：照记 1 次；开头就出错的不记", async () => {
    const ac = new AbortController();
    桩.跑背调.mockImplementationOnce(async () => {
      ac.abort();
      throw new TypeError("Invalid state: Controller is already closed");
    });
    expect(await 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, ac.signal)).toEqual({ ok: false, error: "已停止" });
    expect(桩.记用量).toHaveBeenCalledTimes(1);
    // 没断开的异常照常往外抛，不记
    桩.跑背调.mockRejectedValueOnce(new Error("boom"));
    await expect(背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal)).rejects.toThrow("boom");
    expect(桩.记用量).toHaveBeenCalledTimes(1);
  });

  it("路由：浏览器断开后流已取消，编排里再 send 不抛，停下那次照记 1 次", async () => {
    const { POST } = await import("@/app/api/ai/stream/route");
    let 放行!: () => void;
    const 等 = new Promise<void>((r) => (放行 = r));
    桩.跑背调.mockImplementationOnce(async (o: { 发: (e: unknown) => void; signal: AbortSignal }) => {
      await 等;
      o.发({ type: "stage", stage: "identify", status: "error" });
      return { ok: false, error: "已停止", 退了: false, 花过: true };
    });
    const ac = new AbortController();
    const res = await POST(new Request("http://t.test/api/ai/stream", { method: "POST", signal: ac.signal, body: JSON.stringify({ mode: "research", company: "Lumora Trading GmbH", customerId: "c1" }) }));
    const 读 = res.body!.getReader();
    await 读.read();
    await 读.cancel();
    ac.abort();
    放行();
    await vi.waitFor(() => expect(桩.记用量).toHaveBeenCalledTimes(1));
  });

  it("首页发起（不带客户）：没有业务角色的、只读角色不能发起（找公司那条也一样），不占次数", async () => {
    桩.我.v = { id: "nobody", name: "没角色", role: "SALES" };
    expect(await 背调一次({ company: "Lumora Trading GmbH" }, 收().send, new AbortController().signal)).toEqual({ ok: false, error: 背调权限话.没角色 });
    expect(await 背调一次({ company: undefined, person: { name: "Anna", phone: "+49 40 0000 0000" } }, 收().send, new AbortController().signal)).toEqual({ ok: false, error: 背调权限话.没角色 });
    桩.我.v = { id: "adm", name: "管理员", role: "ADMIN" };
    expect(await 背调一次({ company: "Lumora Trading GmbH" }, 收().send, new AbortController().signal)).toEqual({ ok: false, error: 只读角色话 });
    expect(桩.跑背调).not.toHaveBeenCalled();
    expect(桩.找公司).not.toHaveBeenCalled();
    expect(桩.库.auditLog.count).not.toHaveBeenCalled();
    expect(能首页背调({ id: "s", name: "销售甲" }, 组织of())).toBe(true);
    expect(能首页背调({ id: "nobody", name: "x" }, 组织of())).toBe(false);
    expect(能首页背调({ id: "s", name: "销售甲" }, null)).toBe(false);
  });

  it("不是企业版：不查次数、不上锁、不存表（照旧）", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    const r = await 背调一次({ company: "Lumora Trading GmbH", customerId: "c1" }, 收().send, new AbortController().signal);
    expect(r.ok).toBe(true);
    expect(桩.库.auditLog.count).not.toHaveBeenCalled();
    expect(桩.库.entCustomerResearch.create).not.toHaveBeenCalled();
  });
});
