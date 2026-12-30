/**
 * 慢查询 / 慢事务 / 事件循环堵塞日志（T-0747，lib/slow-log.ts、lib/loop-delay.ts）。时钟是注入的，不真等。名字都是编的
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const 请求头 = vi.hoisted(() => ({ 现在: null as Headers | null }));
vi.mock("next/headers", () => ({
  headers: async () => {
    if (!请求头.现在) throw new Error("不在请求里");
    return 请求头.现在;
  },
}));
const 堵 = vi.hoisted(() => ({ max: 0, 清了: 0 }));
vi.mock("node:perf_hooks", async (原) => ({
  ...(await 原<typeof import("node:perf_hooks")>()),
  monitorEventLoopDelay: () => ({ enable: () => true, get max() { return 堵.max; }, reset: () => { 堵.清了++; 堵.max = 0; } }),
}));

import { prisma } from "@/lib/prisma";
import { 关读通道 } from "@/lib/read-pool";

const 假值 = "测试假名甲-13900000000";
const 原环境 = { ...process.env };

let 行: string[] = [];
let 钟 = 0;
let 每看一次走 = 0;
// lib/prisma 加载时发的几句 PRAGMA 先按真时钟跑完，免得跨在换钟前后算出个假的慢查询
beforeAll(async () => {
  await 查();
  await new Promise((r) => setTimeout(r, 300));
});
beforeEach(() => {
  行 = [];
  // 每个用例另起一段时间，限行的窗口不串
  钟 += 10_000_000;
  每看一次走 = 0;
  请求头.现在 = null;
  vi.spyOn(performance, "now").mockImplementation(() => (钟 += 每看一次走));
  vi.spyOn(console, "log").mockImplementation((...a) => {
    const s = a.join(" ");
    if (s.startsWith("[crm-slow]")) 行.push(s);
  });
});
afterEach(async () => {
  vi.restoreAllMocks();
  process.env = { ...原环境 };
  await 关读通道();
});

const 读行 = () => 行.map((s) => JSON.parse(s.slice("[crm-slow] ".length)) as Record<string, unknown>);
const 过一拍 = () => new Promise((r) => setTimeout(r, 20));
const 查 = () => prisma.setting.findMany({ where: { key: 假值 } });

describe("接在 lib/prisma 上", () => {
  it("没超线一行不记", async () => {
    await 查();
    await prisma.$transaction(async (tx) => tx.setting.count());
    await 过一拍();
    expect(行).toEqual([]);
  });

  it("慢查询记表名、操作、毫秒、等连接、主通道，不带参数", async () => {
    process.env.CRM_READ_POOL = "0";
    每看一次走 = 1500;
    await 查();
    expect(读行()).toEqual([{ kind: "query", model: "Setting", action: "findMany", ms: 1500, wait: 0, via: "主" }]);
    expect(行.join()).not.toContain("测试假名");
    expect(行.join()).not.toContain("1390000");
  });

  it("裸 SQL 表名记「裸SQL」，不带原文", async () => {
    process.env.CRM_READ_POOL = "0";
    每看一次走 = 1500;
    await prisma.$queryRaw`SELECT ${假值} AS a`;
    expect(读行()).toMatchObject([{ kind: "query", model: "裸SQL", action: "queryRaw", via: "主" }]);
    expect(行.join()).not.toContain("SELECT");
    expect(行.join()).not.toContain("测试假名");
  });

  it("走只读通道的记「读」", async () => {
    process.env.CRM_ENTERPRISE = "1";
    delete process.env.CRM_READ_POOL;
    delete process.env.DESKTOP_LOCAL;
    delete process.env.MULTI_TENANT;
    每看一次走 = 1500;
    await 查();
    expect(读行()).toContainEqual(expect.objectContaining({ kind: "query", model: "Setting", action: "findMany", via: "读" }));
  });

  it("慢的交互式事务记毫秒和动作编号前 8 位；不在请求里写不知道", async () => {
    process.env.CRM_READ_POOL = "0";
    请求头.现在 = new Headers({ "next-action": "abcdef0123456789" });
    每看一次走 = 1500;
    await prisma.$transaction(async (tx) => tx.setting.count());
    await vi.waitFor(() => expect(读行().filter((x) => x.kind === "tx")).toMatchObject([{ by: "abcdef01" }]));
    expect(Number(读行().find((x) => x.kind === "tx")!.ms)).toBeGreaterThan(1000);

    行 = [];
    请求头.现在 = null;
    await prisma.$transaction(async (tx) => tx.setting.count());
    await vi.waitFor(() => expect(读行().filter((x) => x.kind === "tx")).toMatchObject([{ by: "不知道" }]));
  });

  it("出错的查询照样抛原来的错", async () => {
    await expect(prisma.$queryRawUnsafe("SELECT * FROM no_such_table")).rejects.toThrow(/no_such_table|no such table/);
  });
});

it("事务当场抛错也还位：之后排队的照样算得出等了多久", async () => {
  let 第几 = 0;
  const 等 = (毫秒: number) => new Promise((r) => setTimeout(() => { 钟 += 毫秒; r(1); }, 5));
  const { 计时 } = await import("@/lib/slow-log");
  const 假 = 计时({
    _executeRequest: () => 等(1500),
    _transactionWithCallback: () => { if (第几++ === 0) throw new Error("当场抛"); return 等(1500); },
    _transactionWithArray: async () => [],
  }, "主", 1);
  const c = 假 as unknown as { _transactionWithCallback: () => Promise<unknown>; _executeRequest: (p: object) => Promise<unknown> };
  await expect(c._transactionWithCallback()).rejects.toThrow("当场抛");
  await Promise.all([c._executeRequest({ model: "甲" }), c._executeRequest({ model: "乙" })]);
  await 过一拍();
  // 位子没还的话，两句都排在队里、都算没等
  expect(读行().map((x) => x.wait)).toEqual([0, 1500]);
});

describe("排队账、限行", () => {
  it("一个连接：后发的等到前一个做完", async () => {
    const { 排队账 } = await import("@/lib/slow-log");
    const 账 = 排队账(1);
    const 甲 = 账.进(0);
    const 乙 = 账.进(10);
    const 丙 = 账.进(20);
    expect(账.出(甲, 1200)).toBe(0);
    expect(账.出(乙, 1300)).toBe(1190);
    expect(账.出(丙, 1400)).toBe(1280);
    expect(账.出(账.进(2000), 2001)).toBe(0);
  });

  it("4 个连接：前 4 个不用等", async () => {
    const { 排队账 } = await import("@/lib/slow-log");
    const 账 = 排队账(4);
    const 票 = [0, 1, 2, 3, 4].map((t) => 账.进(t));
    账.出(票[1], 100);
    expect(账.出(票[4], 300)).toBe(96);
    expect(账.出(票[0], 400)).toBe(0);
  });

  it("一分钟最多 30 行，过了这一分钟接着记", async () => {
    const { 记慢 } = await import("@/lib/slow-log");
    for (let i = 0; i < 40; i++) 记慢({ kind: "loop", ms: 600 }, 钟 + i);
    expect(行).toHaveLength(30);
    记慢({ kind: "loop", ms: 600 }, 钟 + 60_001);
    expect(行).toHaveLength(31);
  });
});

describe("事件循环堵塞", () => {
  it("每 30 秒看一次，超过 500 毫秒记一行，定时器 unref", async () => {
    vi.useFakeTimers();
    const 起钟 = vi.spyOn(globalThis, "setInterval");
    try {
      const { 起堵塞监视 } = await import("@/lib/loop-delay");
      起堵塞监视();
      起堵塞监视();
      expect(起钟).toHaveBeenCalledTimes(1);
      expect(起钟.mock.calls[0][1]).toBe(30_000);
      堵.max = 400e6;
      vi.advanceTimersByTime(30_000);
      expect(行).toEqual([]);
      堵.max = 920e6;
      vi.advanceTimersByTime(30_000);
      expect(读行()).toEqual([{ kind: "loop", ms: 900 }]);
      expect(堵.清了).toBe(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
