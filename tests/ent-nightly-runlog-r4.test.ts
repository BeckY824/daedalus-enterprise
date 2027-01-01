/**
 * 夜扫运行记录 r4（T-0990）：未读抄送、共享确认、待补建提醒、链表统计、飞书补推、AI 余额提醒进「跑成 / 没跑 / 出错」。
 * 库是假的：默认各表空；坏 = 一碰就抛；坏方法 = 只有那一个方法抛。时钟从 1970 起点推，不写日历日期。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 态 = vi.hoisted(() => ({
  行: [] as Record<string, unknown>[], 坏: false, 坏方法: "", 表: {} as Record<string, unknown[]>, 单: {} as Record<string, unknown>, 视图: false, 开: true, 源: "https://api.b.ai/v1",
}));
vi.mock("@/lib/prisma", () => {
  const 做 = (名: string, 法: string) => async () => {
    if (态.坏 || 态.坏方法 === `${名}.${法}`) throw new Error("db down 13800138000");
    if (法 === "findMany" || 法 === "groupBy") return 态.表[名] ?? [];
    if (法 === "updateMany" || 法 === "deleteMany") return { count: 1 };
    return 态.单[名] ?? null;
  };
  const 库 = new Proxy({}, { get: (_t, 名) => {
    if (typeof 名 !== "string" || 名 === "then") return undefined;
    if (名 === "$executeRawUnsafe") return 做("sql", "exec");
    if (名 === "$queryRawUnsafe") return async () => [{ n: 1 }];
    return new Proxy({}, { get: (_x, 法) => 做(名, String(法)) });
  } });
  return { prisma: 库, defaultClient: 库 };
});
vi.mock("@/lib/settings", async (原) => ({ ...(await 原<object>()), getSetting: async () => null, setSetting: async () => {}, invalidateSettingsCache: () => {} }));
vi.mock("@/lib/read-pool", () => ({ 换读通道: () => {} }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/enterprise/cn-workday", async (原) => ({ ...(await 原<object>()), 刷新公司自定日: async () => {} }));
vi.mock("@/lib/enterprise/org", async (原) => ({ ...(await 原<object>()), 读组织于: async () => ({ 成员: new Map(), 部门: new Map() }) }));
vi.mock("@/lib/enterprise/tri-state-people", async (原) => ({ ...(await 原<object>()), 系统管理员们: () => [] }));
vi.mock("@/lib/enterprise/repeat-inquiry", async (原) => ({ ...(await 原<object>()), 待指定上级: () => null }));
vi.mock("@/lib/enterprise/notify", async (原) => ({ ...(await 原<object>()), notify: async () => {} }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图中跳过: async () => 态.视图 }));
vi.mock("@/lib/enterprise/reply-overdue", async (原) => ({ ...(await 原<object>()), 超时自动转开着: async () => 态.开 }));
vi.mock("@/lib/llm-config", () => ({ getLlmConfig: async () => ({ baseUrl: 态.源, apiKey: "k" }) }));
vi.mock("@/lib/telemetry/store", () => ({ 遥测开着: () => true, 写一条: (x: Record<string, unknown>) => { 态.行.push(x); return true; } }));

import { 盯夜扫任务, 记夜扫没跑, 重置夜扫连败 } from "@/lib/telemetry/job-error";
import { 钟上未读抄送 } from "@/lib/enterprise/unread-cc";
import { 钟上共享确认 } from "@/lib/enterprise/share-confirm";
import { 钟上见面提醒 } from "@/lib/enterprise/prebrief-push";
import { 钟上待补建提醒 } from "@/lib/enterprise/repeat-unbuilt-clock";
import { 夜里分析链表, 忘掉链表分析记号 } from "@/lib/enterprise/reply-overdue-stats";
import { 处理重推请求 } from "@/packs/feishu/lib/feishu-repush";
import { 钟上余额提醒 } from "@/lib/enterprise/ai-balance-low";

const 时 = 3_600_000;
const 白天 = new Date((7 * 24 + 3) * 时); // 注入的钟：北京周四 11:00
const 夜里 = new Date(白天.getTime() - 8 * 时); // 北京周四 03:00
const 周六 = new Date(白天.getTime() + 48 * 时);

const 种 = (名: string) => 态.行.filter((x) => x.route === `夜扫/${名}`).map((x) => (x.type === "夜扫任务出错" ? x.n : "跑成"));
const 跑 = (名: string, 做: () => Promise<unknown>) => 盯夜扫任务(名, 做).catch(() => null);
/** 先败一次，再跑被测的：没跑 = 什么都不写、连败留着（再败一次 n=2） */
const 应没跑 = async (名: string, 做: () => Promise<unknown>) => {
  const 败 = () => 跑(名, async () => { throw new Error("x"); });
  await 败(); await 跑(名, 做); await 败();
  expect(种(名)).toEqual([1, 2]);
};

beforeEach(() => {
  Object.assign(态, { 行: [], 坏: false, 坏方法: "", 表: {}, 单: {}, 视图: false, 开: true });
  重置夜扫连败(); 忘掉链表分析记号();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const 项们: [string, (d: Date) => Promise<unknown>][] = [
  ["未读抄送", 钟上未读抄送], ["共享确认", 钟上共享确认], ["待补建提醒", 钟上待补建提醒], ["链表统计", 夜里分析链表], ["飞书补推", 处理重推请求],
];
describe("T-0990 库坏了记出错、好了记跑成", () => {
  it.each(项们)("%s：连坏 3 遍 n=1,2,3，好了写一条跑成；不带号码", async (名, 做) => {
    态.坏 = true;
    for (let i = 0; i < 3; i++) await 跑(名, () => 做(白天));
    态.坏 = false;
    await 跑(名, () => 做(白天));
    await 跑(名, () => 做(白天));
    expect(种(名)).toEqual([1, 2, 3, "跑成"]);
    expect(JSON.stringify(态.行)).not.toContain("13800138000");
  });
});

describe("T-0990 早退记没跑", () => {
  it("未读抄送：夜里、休息日、开关关着、视图中", async () => {
    await 应没跑("未读抄送", () => 钟上未读抄送(夜里));
    态.行 = []; 重置夜扫连败();
    await 应没跑("未读抄送", () => 钟上未读抄送(周六));
    态.行 = []; 重置夜扫连败(); 态.开 = false;
    await 应没跑("未读抄送", () => 钟上未读抄送(白天));
    态.行 = []; 重置夜扫连败(); 态.开 = true; 态.视图 = true;
    await 应没跑("未读抄送", () => 钟上未读抄送(白天));
  });
  it("共享确认、待补建提醒：视图中", async () => {
    态.视图 = true;
    await 应没跑("共享确认", () => 钟上共享确认(白天));
    await 应没跑("待补建提醒", () => 钟上待补建提醒(白天));
  });
  it("见面提醒：开关没开", async () => {
    await 应没跑("见面提醒", () => 钟上见面提醒(白天));
  });
});

describe("T-0990 逐条吞错：该办的一条都没办成才算出错", () => {
  const 补建行 = (id: string) => ({ id, customerId: "c", unbuilt: JSON.stringify({ 状态: "待补建", 逐条提醒: true, 交的时间: new Date(夜里.getTime() - 3 * 时).toISOString(), 交的人: { id: "u", 名: "甲" } }) });
  it("待补建提醒：全没办成记出错；夜里留着的记没跑；办成了记跑成", async () => {
    态.表 = { entDupeHit: [补建行("h1")], customer: [{ id: "c", customerNo: 1, salesOwnerId: "u", pool: null }] };
    态.坏方法 = "entDupeHit.updateMany";
    await 跑("待补建提醒", () => 钟上待补建提醒(白天));
    expect(种("待补建提醒")).toEqual([1]);
    态.坏方法 = "";
    await 跑("待补建提醒", () => 钟上待补建提醒(夜里));
    expect(种("待补建提醒")).toEqual([1]);
    await 跑("待补建提醒", () => 钟上待补建提醒(白天));
    expect(种("待补建提醒")).toEqual([1, "跑成"]);
  });
  it("共享确认：全没办成记出错", async () => {
    态.表 = { entShareConfirm: [{ id: "s", projectId: "p", customerId: "c", creatorId: "u", createdAt: 夜里, remindedAt: null, project: { name: "QA" } }] };
    态.坏方法 = "customer.findUnique";
    await 跑("共享确认", () => 钟上共享确认(白天));
    expect(种("共享确认")).toEqual([1]);
  });
});

describe("T-0990 AI 余额提醒", () => {
  const 查 = () => 钟上余额提醒(白天.getTime());
  it("没设提醒线记没跑；库坏了、查不到余额记出错；查到了记跑成", async () => {
    await 应没跑("AI 余额提醒", 查);
    态.行 = []; 重置夜扫连败();
    态.坏 = true; await 跑("AI 余额提醒", 查);
    态.坏 = false; 态.单 = { setting: { value: JSON.stringify({ 线: 10 }) } };
    vi.stubGlobal("fetch", async () => { throw new Error("网断"); });
    await 跑("AI 余额提醒", 查);
    expect(种("AI 余额提醒")).toEqual([1, 2]);
    vi.stubGlobal("fetch", async () => ({ ok: true, status: 200, json: async () => ({ success: true, data: { api_key_type: "personal", personal_balance: 99 } }) }));
    await 跑("AI 余额提醒", 查);
    expect(种("AI 余额提醒")).toEqual([1, 2, "跑成"]);
  });
  it("域名不认识：运行记录写明没查到，不发请求（T-1036）", async () => {
    const 发 = vi.fn(); vi.stubGlobal("fetch", 发);
    态.单 = { setting: { value: JSON.stringify({ 线: 10 }) } }; 态.源 = "https://relay.example.com/v1";
    try {
      await 跑("AI 余额提醒", 查);
      expect(态.行.filter((x) => x.route === "夜扫/AI 余额提醒")).toMatchObject([{ type: "夜扫任务出错", name: "AiBalanceHostUnknown", n: 1 }]);
      expect(发).not.toHaveBeenCalled();
    } finally { 态.源 = "https://api.b.ai/v1"; }
  });
});

it("T-0990 告警：六项连败 3 次认得出、报我方；没跑和跑成都不报", async () => {
  const { 评规则 } = await import("../scripts/ent-alert.mjs");
  const 名们 = [...项们.map(([名]) => 名), "AI 余额提醒"];
  for (const 名 of 名们) { await 跑(名, async () => 1); await 跑(名, async () => 记夜扫没跑(名)); }
  vi.useFakeTimers({ toFake: ["Date"], now: 白天 });
  const 现在 = 白天.getTime();
  expect(评规则(态.行, 现在)).toEqual([]);
  for (const 名 of 名们) for (let i = 0; i < 3; i++) await 跑(名, async () => { throw new Error("x"); });
  const 报 = 评规则(态.行, 现在) as { 键: string; 客户: boolean }[];
  expect(报.map((x) => x.键).sort()).toEqual(名们.map((n) => `R5:夜扫/${n}`).sort());
  expect(报.every((x) => !x.客户)).toBe(true);
});
