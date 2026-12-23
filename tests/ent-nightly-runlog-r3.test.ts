/**
 * 夜扫运行记录 r3：子级 / 逐行吞错也记一条
 * - 到期提醒 稳()：来源各自 catch；一遍里几个来源都坏只记一条（连败不被一遍灌满）
 * - 定时分配逐行 catch：这一遍全部行都失败才记一条；有行成功不记
 * （超时自动转、验证时限的逐行 catch 用同一写法，未在此起整套假库；见 PR 正文覆盖范围）
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const 状态 = vi.hoisted(() => ({ 行们: [] as Record<string, unknown>[], 到点: [] as { id: string }[], 更新失败: new Set<string>(), 调用: 0 }));
const 抛 = vi.hoisted(() => () => { throw new Error("db down 13800138000"); });

vi.mock("@/lib/prisma", () => {
  const p: unknown = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : p), apply: 抛 });
  const 项目 = {
    updateMany: async (a: { where: { id?: string } }) => {
      if (!a.where.id) return { count: 0 }; // 作废失效定时
      if (状态.更新失败.has(a.where.id)) 抛();
      return { count: 0 }; // 没占到：算「没分出去」，不抛
    },
    findMany: async () => 状态.到点.map((x) => ({ id: x.id, name: "n", creatorId: "c", scheduledAssignAt: new Date(0), scheduledAssignTo: null })),
  };
  return { prisma: new Proxy({ project: 项目 }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : p) }), defaultClient: p };
});
vi.mock("@/lib/settings", () => ({ getSetting: async () => null, setSetting: async () => {} }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/enterprise/view-as", () => ({ 视图中跳过: async () => false, 正在切换视图: () => false }));
vi.mock("@/lib/enterprise/org", async (orig) => ({ ...(await orig<object>()), 读组织: async () => 抛() }));
vi.mock("@/lib/telemetry/store", () => ({
  遥测开着: () => true,
  写一条: (x: Record<string, unknown>) => { 状态.行们.push(x); return true; },
}));

import { 盯夜扫任务, 重置夜扫连败 } from "@/lib/telemetry/job-error";
import { 钟上到期提醒明细 } from "@/lib/enterprise/due-notice";
import { 钟上定时分配 } from "@/lib/enterprise/scheduled-assign";

const ns = (任务: string) => 状态.行们.filter((x) => x.type === "夜扫任务出错" && String(x.route) === `夜扫/${任务}`).map((x) => x.n);

beforeEach(() => {
  状态.行们 = [];
  状态.到点 = [];
  状态.更新失败 = new Set();
  重置夜扫连败();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-30T03:00:00Z")); // 北京 11:00 周一
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("到期提醒 稳()：来源各自坏也记", () => {
  it("四个来源都坏：这一遍只记一条（n=1），再来一遍 n=2，不带号码", async () => {
    await 盯夜扫任务("到期提醒", () => 钟上到期提醒明细(new Date()));
    expect(ns("到期提醒")).toEqual([1]);
    vi.setSystemTime(new Date("2026-11-30T03:01:00Z"));
    await 盯夜扫任务("到期提醒", () => 钟上到期提醒明细(new Date()));
    expect(ns("到期提醒")).toEqual([1, 2]);
    expect(JSON.stringify(状态.行们)).not.toContain("13800138000");
  });
});

describe("定时分配逐行 catch", () => {
  it("这一遍全部行都失败 → 记一条（连着三遍 n=1,2,3）", async () => {
    状态.到点 = [{ id: "a" }, { id: "b" }];
    状态.更新失败 = new Set(["a", "b"]);
    for (let i = 0; i < 3; i++) await 盯夜扫任务("定时分配", () => 钟上定时分配(new Date()));
    expect(ns("定时分配")).toEqual([1, 2, 3]);
  });
  it("有行成功（哪怕另一行失败）→ 不记", async () => {
    状态.到点 = [{ id: "a" }, { id: "b" }];
    状态.更新失败 = new Set(["a"]);
    await 盯夜扫任务("定时分配", () => 钟上定时分配(new Date()));
    expect(ns("定时分配")).toEqual([]);
  });
  it("没有到点的行 → 不记", async () => {
    await 盯夜扫任务("定时分配", () => 钟上定时分配(new Date()));
    expect(ns("定时分配")).toEqual([]);
  });
});
