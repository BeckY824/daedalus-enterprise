/**
 * 夜扫运行记录 r2：
 * - 内部吞错的 7 项（定时分配、指定回复提醒、超时自动转、验证时限、移交作废、挂靠审批、到期提醒）真模块 + 库一碰就抛：外层包装也要记到、n 递增
 * - 先记节流时刻的 2 项（到期提醒、飞书推送）：出错 → 被节流跳过 → 再出错，n 到 3；节流跳过不清零
 * - 夜扫行不进 R1 / R3 的客户群（见 ent-alert.test.ts）；类名带 5 位以上数字记成 Error
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const 行们 = vi.hoisted(() => ({ 值: [] as Record<string, unknown>[] }));
const 坏库 = vi.hoisted(() => {
  const 抛 = () => { throw new Error("db down 13800138000"); };
  const 递归: unknown = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : 递归), apply: 抛 });
  return { 递归, 抛 };
});

vi.mock("@/lib/prisma", () => ({ prisma: 坏库.递归, defaultClient: 坏库.递归 }));
vi.mock("@/lib/settings", () => ({ getSetting: async () => 坏库.抛(), setSetting: async () => 坏库.抛() }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/enterprise/view-as", () => ({ 视图中跳过: async () => 坏库.抛(), 正在切换视图: () => false }));
vi.mock("@/lib/telemetry/store", () => ({
  遥测开着: () => true,
  写一条: (x: Record<string, unknown>) => { 行们.值.push(x); return true; },
}));

import { 盯夜扫任务, 记夜扫结果, 记夜扫没跑, 重置夜扫连败, 夜扫出错行, 夜扫出错类, 夜扫跑成类 } from "@/lib/telemetry/job-error";
import { 钟上到期提醒明细 } from "@/lib/enterprise/due-notice";
import { 收拾卡住的推送 } from "@/packs/feishu/lib/feishu-push";
import { 钟上定时分配 } from "@/lib/enterprise/scheduled-assign";
import { 钟上指定回复提醒 } from "@/lib/enterprise/reply-notice";
import { 钟上超时自动转 } from "@/lib/enterprise/reply-overdue";
import { 钟上验证时限 } from "@/lib/project/lead-verify-timeout";
import { 挂起移交作废 } from "@/lib/enterprise/handover-expire";
import { 关闭未审完挂靠 } from "@/lib/enterprise/attach-approval";
import { 每天清一次 } from "@/lib/enterprise/soft-delete";

const 路由们 = () => 行们.值.map((x) => String(x.route).slice(3));
const ns = (任务: string) => 行们.值.filter((x) => String(x.route) === `夜扫/${任务}`).map((x) => x.n);

beforeEach(() => {
  行们.值 = [];
  重置夜扫连败();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-30T03:00:00Z")); // 北京 11:00 周一
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const 走分钟 = (分: number) => vi.setSystemTime(new Date(Date.parse("2026-11-30T03:00:00Z") + 分 * 60_000));

describe("内部吞错的任务：外层包装也记得到", () => {
  const 们: [string, (d: Date) => Promise<unknown>][] = [
    ["定时分配", 钟上定时分配],
    ["指定回复提醒", 钟上指定回复提醒],
    ["超时自动转", 钟上超时自动转],
    ["验证时限", 钟上验证时限],
    ["移交作废", 挂起移交作废],
    ["挂靠审批", 关闭未审完挂靠],
    ["到期提醒", 钟上到期提醒明细],
  ];
  for (const [名, 跑] of 们) {
    it(`${名}：库坏了 → 自己吞错但记一条；连着 3 遍 n=1,2,3（不被外层的「成功」清零）；不抛、不带号码`, async () => {
      for (let i = 0; i < 3; i++) {
        走分钟(i);
        await expect(盯夜扫任务(名, () => 跑(new Date()))).resolves.toBeDefined();
      }
      expect(ns(名)).toEqual([1, 2, 3]);
      expect(JSON.stringify(行们.值)).not.toContain("13800138000");
    });
  }
});

describe("先记节流时刻的两项：出错回滚节流，不躲着", () => {
  it("到期提醒：出错 → 下一分钟不被节流、再出错 → 再下一分钟再出错，n 到 3", async () => {
    for (let i = 0; i < 3; i++) {
      走分钟(i);
      await 盯夜扫任务("到期提醒", () => 钟上到期提醒明细(new Date()));
    }
    expect(ns("到期提醒")).toEqual([1, 2, 3]);
  });

  it("飞书推送：库出错抛 → 节流退回 → 下一分钟再抛，n 到 3", async () => {
    for (let i = 0; i < 3; i++) {
      走分钟(i);
      await expect(盯夜扫任务("飞书推送", () => 收拾卡住的推送(new Date()))).rejects.toThrow();
    }
    expect(ns("飞书推送")).toEqual([1, 2, 3]);
  });

  it("节流跳过不算成功：出错一次后「没跑」的返回不清零，下一次出错 n=2；真成功才清零", async () => {
    await 盯夜扫任务("x", async () => { 记夜扫结果("x", { e: new Error("a") }, 0); });
    await 盯夜扫任务("x", async () => { 记夜扫没跑("x"); return 0; });
    await 盯夜扫任务("x", async () => { 记夜扫结果("x", { e: new Error("a") }, 0); });
    expect(ns("x")).toEqual([1, 2]);
    await 盯夜扫任务("x", async () => 1); // 真成功
    await 盯夜扫任务("x", async () => { 记夜扫结果("x", { e: new Error("a") }, 0); });
    // 真成功那次写一条「跑成」（T-0885，不带 n），排在两次连败之后；连败数从 1 重新数
    expect(行们.值.map((x) => [x.type, x.n])).toStrictEqual([[夜扫出错类, 1], [夜扫出错类, 2], [夜扫跑成类, undefined], [夜扫出错类, 1]]);
    expect(路由们().every((r) => r === "x")).toBe(true);
  });
});

describe("回收站清理：失败后的节流期不清零连败", () => {
  it("失败一次后，30 分钟节流内再跑包装：不清零，n 保持 1；节流后再败 n=2", async () => {
    const g = globalThis as unknown as { __entTrashPurgedDay?: string; __entTrashFailedAt?: number };
    g.__entTrashPurgedDay = undefined;
    g.__entTrashFailedAt = undefined;
    await expect(盯夜扫任务("回收站清理", () => 每天清一次(new Date()))).rejects.toThrow();
    expect(ns("回收站清理")).toEqual([1]);
    走分钟(5);
    await expect(盯夜扫任务("回收站清理", () => 每天清一次(new Date()))).resolves.toBeNull();
    走分钟(40);
    await expect(盯夜扫任务("回收站清理", () => 每天清一次(new Date()))).rejects.toThrow();
    expect(ns("回收站清理")).toEqual([1, 2]);
    g.__entTrashFailedAt = undefined;
  });
});

describe("类名", () => {
  it("连续 5 位以上数字的类名记成 Error；正常类名照旧", () => {
    class a13800138000 extends Error {}
    const 坏 = new a13800138000("x");
    坏.name = "a13800138000";
    expect(夜扫出错行("合并申请", 坏, 1, 1).name).toBe("Error");
    expect(夜扫出错行("合并申请", new TypeError("x"), 1, 1).name).toBe("TypeError");
    expect(夜扫出错行("合并申请", Object.assign(new Error("x"), { name: "Foo1234" }), 1, 1).name).toBe("Foo1234");
  });
});
