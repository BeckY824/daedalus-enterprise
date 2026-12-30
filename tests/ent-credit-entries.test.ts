/**
 * B1-3：10 个 AI 计量入口逐个守住——源码里确实调了计量（入口名 + 配置取点数），
 * 且每个入口名在「只记账」授权下点数不够也照常跑、照常记账；点数基准走配置、读不到用默认。
 * 授权状态直接注入；用户 id 是编造的；时钟拨到当下 +400 天。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 余额, 对账 } from "@/lib/enterprise/credit";
import { 计量调用, 取预估点数, 默认预估点数, 点数配置键, 清授权缓存, type 计量入口名 } from "@/lib/enterprise/credit-meter";
import { setSetting } from "@/lib/settings";
import type { 授权状态 } from "@/lib/license";

const 入口们: [计量入口名, string, number][] = [
  ["ai-reply", "src/lib/agent/reply-actions.ts", 1],
  ["ai-paste", "src/app/(app)/customers/ai.ts", 1],
  ["ai-parse", "src/app/(app)/customers/[id]/ai.ts", 1],
  ["ai-brief", "src/app/(app)/customers/[id]/ai.ts", 1],
  ["ai-wakeup", "src/app/(app)/dashboard/ai.ts", 1],
  ["ai-invite", "src/packs/channels/ui/ai.ts", 1],
  ["ai-research", "src/lib/research/stream.ts", 2],
  ["ai-coach-rec", "src/lib/enterprise/recording/rec-jobs.ts", 1],
  ["ai-follow-rec", "src/lib/enterprise/follow-rec-summary.ts", 1],
  ["ai-profile-suggest", "src/lib/project/profile-suggest.ts", 1],
  ["ai-ask", "src/app/api/ai/stream/route.ts", 1],
  ["asr", "src/lib/enterprise/recording/rec-jobs.ts", 1],
  ["ai-prebrief", "src/lib/agent/prebrief.ts", 1],
  ["ai-review-card", "src/packs/board/lib/review-card.ts", 1],
];
/** 同一个入口名的另一处：不进 入口们（那张表和默认点数表一一对应） */
const 另一处: typeof 入口们 = [["ai-brief", "src/app/(app)/customers/[id]/stuck-ai.ts", 1]];

/** 模块加载时取的真实今天（假时钟之前） */
const 真今 = Date.now();
const 只记账: 授权状态 = { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: new Date().toISOString() } };

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(真今 + 400 * 86400e3);
  await resetDb();
  清授权缓存();
});
afterEach(async () => {
  vi.useRealTimers();
  expect(await 对账()).toMatchObject({ 成立: true });
});

describe("13 个入口源码都接了计量（入口名 + 配置取点数，不再用写死常量）", () => {
  for (const [名, 文件, 次数] of [...入口们, ...另一处]) {
    it(`${名}：${文件} 里 ${次数} 处`, () => {
      const src = readFileSync(文件, "utf8");
      const 处 = src.split(`入口: "${名}"`).length - 1;
      expect(处).toBe(次数);
      expect(src.split(`取预估点数("${名}")`).length - 1).toBe(次数);
      expect(src).not.toMatch(/预估点数\["/);
    });
  }
  it("入口表恰好 13 个，和默认点数表一一对应", () => {
    expect(入口们.map((x) => x[0]).sort()).toEqual(Object.keys(默认预估点数).sort());
  });
});

describe("只记账不拦：每个入口名余额为 0 也照常跑，照常记账", () => {
  for (const [名] of 入口们) {
    it(名, async () => {
      let 跑了 = 0;
      const r = await 计量调用({ 入口: 名, 用户: "u1", 预估点数: () => 取预估点数(名), 授权状态: 只记账 }, async () => (跑了++, "ok"), () => 3);
      expect(r).toBe("ok");
      expect(跑了).toBe(1);
      const h = await prisma.entCreditHold.findFirstOrThrow({ where: { entry: 名 } });
      expect(h).toMatchObject({ status: "已结算", ledgerOnly: true });
      expect(await 余额()).toBe(-3);
    });
  }
});

describe("点数基准走配置，读不到用默认", () => {
  it("X-187 默认：普通对话 1、背调 10", async () => {
    expect(await 取预估点数("ai-ask")).toBe(1);
    expect(await 取预估点数("ai-research")).toBe(10);
  });
  it("没存过配置：每个入口都是默认值", async () => {
    for (const [名] of 入口们) expect(await 取预估点数(名)).toBe(默认预估点数[名]);
  });
  it("配置覆盖默认，没配的入口仍用默认", async () => {
    await setSetting(点数配置键, { "ai-ask": 3, "ai-research": 25 });
    expect(await 取预估点数("ai-ask")).toBe(3);
    expect(await 取预估点数("ai-research")).toBe(25);
    expect(await 取预估点数("ai-paste")).toBe(默认预估点数["ai-paste"]);
  });
  it("配置值不合法（0、负数、字符串、NaN）：用默认", async () => {
    await setSetting(点数配置键, { "ai-ask": 0, "ai-research": -1, "ai-paste": "9", "ai-parse": null });
    expect(await 取预估点数("ai-ask")).toBe(1);
    expect(await 取预估点数("ai-research")).toBe(10);
    expect(await 取预估点数("ai-paste")).toBe(默认预估点数["ai-paste"]);
    expect(await 取预估点数("ai-parse")).toBe(默认预估点数["ai-parse"]);
  });
  it("读配置抛错（库不可用）：用默认，不挡 AI", async () => {
    vi.resetModules();
    vi.doMock("@/lib/settings", () => ({ getSetting: async () => { throw new Error("库忙"); } }));
    try {
      const m = await import("@/lib/enterprise/credit-meter");
      expect(await m.取预估点数("ai-ask")).toBe(1);
      expect(await m.取预估点数("ai-research")).toBe(10);
    } finally {
      vi.doUnmock("@/lib/settings");
      vi.resetModules();
    }
  });
  it("计量调用里预估点数给函数：冻结按函数的值，没有授权时函数不被调用", async () => {
    let 取了 = 0;
    await 计量调用({ 入口: "ai-ask", 用户: "u1", 预估点数: async () => (取了++, 4), 授权状态: { 状态: "缺失", 原因: "x" } }, async () => 1);
    expect(取了).toBe(0);
    await 计量调用({ 入口: "ai-ask", 用户: "u1", 预估点数: async () => (取了++, 4), 授权状态: 只记账 }, async () => 1, () => 0);
    expect(取了).toBe(1);
    expect((await prisma.entCreditHold.findFirstOrThrow()).points).toBe(4);
  });
});
