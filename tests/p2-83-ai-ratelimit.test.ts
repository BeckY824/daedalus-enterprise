/**
 * 二阶段 8.3 第一段：AI 频控落库 + 30 人并发守卫。
 * 假时钟（固定整数毫秒，不读真实时间、不真等）；用户 id 都是编造的。
 */
import { describe, it, expect, beforeEach, afterAll, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 注入授权读取, 注入开关读取, 新功能开着, 授权模式判定 } from "@/lib/capability";
import { 写能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability-data";
import { AI_LIMIT, AI_WINDOW_MS, consumeAiQuota, resetAiQuota } from "@/lib/ai-quota";
import { consumeAiQuotaPersist, consumeUserAiQuotaPersist, 落库频控生效 } from "@/lib/ai-quota-db";
import { 入账, 余额, 对账 } from "@/lib/enterprise/credit";
import { 计量调用, 点数不足错, 清授权缓存 } from "@/lib/enterprise/credit-meter";
import type { 授权状态 } from "@/lib/license";

const T0 = 5_000_000;
const 有效: 授权状态 = { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["*"], 签发时间: "2000-01-01T00:00:00Z" } };
const 缺失: 授权状态 = { 状态: "缺失", 原因: "x" };

let 授权: 授权状态 = 有效;
let 开关: boolean | undefined = true;
// 落库判定直接读开关库（不走 能力()），同时设注入值给 新功能开着 那条用例
async function 设开关(v: boolean | undefined) { 开关 = v; await 写能力开关("ai-rate-limit", v); }
const 还原: (() => void)[] = [];
beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1";
  还原.forEach((f) => f());
  还原.length = 0;
  授权 = 有效;
  还原.push(注入授权读取(() => 授权), 注入开关读取(() => 开关));
  resetAiQuota();
  清授权缓存();
  await resetDb();
  await 设开关(true);
});
afterAll(async () => {
  还原.forEach((f) => f());
  await prisma.$disconnect();
});

describe("生效条件：没授权文件 / 开关没开 = 与内存窗口完全一致，不碰库", () => {
  it("无授权文件（缺失）：行为同 consumeAiQuota，库里 0 行", async () => {
    授权 = 缺失;
    expect(落库频控生效()).toBe(false);
    for (let i = 0; i < AI_LIMIT; i++) expect(await consumeAiQuotaPersist("u1", T0 + i)).toBeNull();
    const 等 = await consumeAiQuotaPersist("u1", T0 + AI_LIMIT);
    resetAiQuota();
    for (let i = 0; i < AI_LIMIT; i++) consumeAiQuota("u1", T0 + i);
    expect(等).toBe(consumeAiQuota("u1", T0 + AI_LIMIT));
    expect(await prisma.entAiHit.count()).toBe(0);
  });
  it("授权有效但开关没设 / 关：不落库", async () => {
    for (const v of [undefined, false]) {
      await 设开关(v);
      expect(落库频控生效()).toBe(false);
      expect(await consumeAiQuotaPersist("u1", T0)).toBeNull();
    }
    expect(await prisma.entAiHit.count()).toBe(0);
  });
  it("授权有效且开关开：落库", async () => {
    expect(落库频控生效()).toBe(true);
    expect(await consumeAiQuotaPersist("u1", T0)).toBeNull();
    expect(await prisma.entAiHit.count()).toBe(1);
  });
  it("key 不在能力表：现状模式（无授权文件）下开关写 true，新功能开着 能打开（防「进了能力表就永远关」）", () => {
    授权 = 缺失;
    expect(Object.values(能力表)).not.toContain("ai-rate-limit");
    开关 = true;
    expect(新功能开着("ai-rate-limit")).toBe(true);
    开关 = undefined;
    expect(新功能开着("ai-rate-limit")).toBe(false);
  });
  it("按授权模式、授权清单不含 ai-rate-limit、开关 true：照样生效（该 key 不在能力表，授权清单写不进）", async () => {
    授权 = { 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: 1000, 点数只记账: false, 启用功能: ["project"], 签发时间: "2000-01-01T00:00:00Z" } };
    expect(授权模式判定()).toBe("按授权");
    expect(落库频控生效()).toBe(true);
    expect(await consumeAiQuotaPersist("u1", T0)).toBeNull();
    expect(await prisma.entAiHit.count()).toBe(1);
  });
  it("现状模式（无授权文件）+ 开关 true：不生效、不落库", async () => {
    授权 = 缺失;
    expect(授权模式判定()).toBe("现状");
    expect(落库频控生效()).toBe(false);
    expect(await consumeAiQuotaPersist("u1", T0)).toBeNull();
    expect(await prisma.entAiHit.count()).toBe(0);
  });
  it("开关没设（授权有效）：不生效", async () => {
    await 设开关(undefined);
    expect(落库频控生效()).toBe(false);
  });
  it("库出错：退回内存窗口，仍正确限流", async () => {
    const 内存版 = vi.spyOn(await import("@/lib/ai-quota"), "consumeAiQuota");
    const 原 = prisma.entAiHit.deleteMany;
    (prisma.entAiHit as { deleteMany: unknown }).deleteMany = () => { throw new Error("db down"); };
    try {
      for (let i = 0; i < AI_LIMIT; i++) expect(await consumeAiQuotaPersist("u1", T0 + i)).toBeNull();
      const 等 = await consumeAiQuotaPersist("u1", T0 + AI_LIMIT);
      expect(等).not.toBeNull();
      expect(等!).toBeGreaterThanOrEqual(1);
      expect(内存版).toHaveBeenCalled();
    } finally {
      内存版.mockRestore();
      (prisma.entAiHit as { deleteMany: unknown }).deleteMany = 原;
    }
    expect(await prisma.entAiHit.count()).toBe(0);
  });
  it("CRM_ENTERPRISE 未设：走内存、不碰 EntAiHit 表", async () => {
    delete process.env.CRM_ENTERPRISE;
    expect(落库频控生效()).toBe(false);
    for (let i = 0; i < AI_LIMIT; i++) expect(await consumeAiQuotaPersist("u1", T0 + i)).toBeNull();
    expect(await consumeAiQuotaPersist("u1", T0 + AI_LIMIT)).not.toBeNull();
    expect(await prisma.entAiHit.count()).toBe(0);
  });

});

describe("落库频控语义同内存版", () => {
  it("前 AI_LIMIT 次放行，下一次拒绝并给等待秒数且不计数；窗口滑过恢复；按键隔离", async () => {
    for (let i = 0; i < AI_LIMIT; i++) expect(await consumeAiQuotaPersist("u1", T0 + i)).toBeNull();
    const 等 = await consumeAiQuotaPersist("u1", T0 + AI_LIMIT);
    expect(等).toBe(Math.ceil((T0 + AI_WINDOW_MS - (T0 + AI_LIMIT)) / 1000));
    expect(await prisma.entAiHit.count({ where: { key: "u1" } })).toBe(AI_LIMIT);
    expect(await consumeAiQuotaPersist("u2", T0)).toBeNull();
    expect(await consumeAiQuotaPersist("u1", T0 + AI_WINDOW_MS + AI_LIMIT)).toBeNull();
  });
  it("多进程也准：内存计数清零（模拟另一个进程）后，库里的计数仍在", async () => {
    for (let i = 0; i < AI_LIMIT; i++) await consumeAiQuotaPersist("u1", T0);
    resetAiQuota();
    expect(await consumeAiQuotaPersist("u1", T0 + 1)).not.toBeNull();
  });
  it("用户键：带 workspaceId 的按租户键隔离", async () => {
    for (let i = 0; i < AI_LIMIT; i++) await consumeUserAiQuotaPersist({ id: "u1", workspaceId: "w1" }, T0);
    expect(await consumeUserAiQuotaPersist({ id: "u1", workspaceId: "w1" }, T0)).not.toBeNull();
    expect(await consumeUserAiQuotaPersist({ id: "u1", workspaceId: "w2" }, T0)).toBeNull();
    expect(await consumeUserAiQuotaPersist({ id: "u1" }, T0)).toBeNull();
  });
});

describe("30 人并发", () => {
  it("30 个用户同时各打 AI_LIMIT+5 次：每人恰好放行 AI_LIMIT 次，库里计数准", async () => {
    const 内存版 = vi.spyOn(await import("@/lib/ai-quota"), "consumeAiQuota");
    还原.push(() => 内存版.mockRestore());
    const 用户 = Array.from({ length: 30 }, (_, i) => `u${i}`);
    const 结果 = await Promise.all(用户.flatMap((u) => Array.from({ length: AI_LIMIT + 5 }, () => consumeAiQuotaPersist(u, T0).then((r) => [u, r] as const))));
    for (const u of 用户) {
      expect(结果.filter(([k, r]) => k === u && r === null).length, u).toBe(AI_LIMIT);
      expect(结果.filter(([k, r]) => k === u && r !== null).length, u).toBe(5);
      expect(await prisma.entAiHit.count({ where: { key: u } }), u).toBe(AI_LIMIT);
    }
    expect(await prisma.entAiHit.count()).toBe(30 * AI_LIMIT);
    expect(内存版).not.toHaveBeenCalled();
  });
  it("同一用户并发 3 倍额度：不超放", async () => {
    const r = await Promise.all(Array.from({ length: AI_LIMIT * 3 }, () => consumeAiQuotaPersist("solo", T0)));
    expect(r.filter((x) => x === null).length).toBe(AI_LIMIT);
    expect(await prisma.entAiHit.count({ where: { key: "solo" } })).toBe(AI_LIMIT);
  });
  it("30 个用户同时扣点：余额只够 12 笔，恰好 12 笔成功，余额不为负，账对得上", async () => {
    await 入账({ 点数: 120, 来源: "月额" });
    const 结果 = await Promise.all(
      Array.from({ length: 30 }, (_, i) =>
        计量调用({ 入口: "ai-test", 用户: `u${i}`, 预估点数: 10, 授权状态: 有效, 请求号: `r${i}` }, async () => "ok").then(
          (v) => v,
          (e) => (e instanceof 点数不足错 ? "不足" : Promise.reject(e)),
        ),
      ),
    );
    expect(结果.filter((x) => x === "ok").length).toBe(12);
    expect(结果.filter((x) => x === "不足").length).toBe(18);
    expect(await 余额()).toBeGreaterThanOrEqual(0);
    expect(await 对账()).toMatchObject({ 成立: true });
  });
});
