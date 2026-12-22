/** 公海分段计时的记录器本身（lib/enterprise/pool-timing.ts）：注入的钟、注入的出口，不碰库 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { 计公海时, 公海段, 记公海标 } from "@/lib/enterprise/pool-timing";
import { 缓存分组数, 测试里开公海分组缓存, 记一次写库 } from "@/lib/enterprise/pool-count-cache";

const 读 = (s: string) => JSON.parse(s.slice(s.indexOf("{")));
const 稍后 = () => new Promise((r) => setImmediate(r));
beforeEach(() => { vi.stubEnv("CRM_POOL_CACHE_STATS", "1"); 测试里开公海分组缓存(true); });
afterEach(() => { vi.unstubAllEnvs(); 测试里开公海分组缓存(false); });

describe("公海计时记录器", () => {
  it("各段记相对起点的起止；同名段跑第二遍另记一格，不盖掉第一遍", async () => {
    let 现 = 1000;
    const 行: string[] = [];
    await 计公海时(async () => {
      现 += 5;
      await 公海段("取段", async () => { 现 += 10; });
      await 公海段("取段", async () => { 现 += 20; });
    }, { 钟: () => 现, 出: (s) => 行.push(s) });
    await 稍后();
    expect(行).toHaveLength(1);
    // 没有「计数」段的（渠道名单）数和行一起到，数总 = 行总
    expect(读(行[0]).段).toEqual({ 取段: [5, 15], "取段#2": [15, 35], 行总: [0, 35], 数总: [0, 35] });
  });

  it("关着：直接执行原函数，返回同一个 Promise，不取时钟", async () => {
    vi.stubEnv("CRM_POOL_CACHE_STATS", "");
    const 钟 = vi.fn(() => 0), 出 = vi.fn();
    const p = Promise.resolve(1);
    await 计公海时(async () => { expect(公海段("计数", () => p)).toBe(p); 记公海标("先出", true); }, { 钟, 出 });
    await 稍后();
    expect(钟).not.toHaveBeenCalled();
    expect(出).not.toHaveBeenCalled();
  });

  it("惰性的 thenable（Prisma 的查询）只被启动一次", async () => {
    let 次 = 0;
    const 惰 = { then: (好: (v: number) => unknown) => { 次++; return Promise.resolve(7).then(好); } } as unknown as Promise<number>;
    let 得 = 0;
    await 计公海时(async () => { 得 = await 公海段("取段", () => 惰); }, { 出: () => {} });
    await 稍后();
    expect([得, 次]).toEqual([7, 1]);
  });

  it("段里抛错照样抛给调用方；整页失败不打，除非是计数失败", async () => {
    const 行: string[] = [];
    const 坏 = (名: "骨架" | "计数") => 计公海时(() => 公海段(名, async () => { throw new Error("x"); }), { 出: (s) => 行.push(s) });
    await expect(坏("骨架")).rejects.toThrow("x");
    await 稍后();
    expect(行).toHaveLength(0);
    await expect(坏("计数")).rejects.toThrow("x");
    await 稍后();
    expect(行.map((s) => 读(s).数失败)).toEqual([1]);
  });

  it("整页先失败、别的路还在跑：后面才起的计数再失败也不补打；计数失败打过的，晚到的段不打第二行", async () => {
    const 行: string[] = [];
    const 出 = (s: string) => 行.push(s);
    const 坏 = async () => { throw new Error("x"); };
    const 晚起 = async (名: "计数" | "取段") => { await 稍后(); await 公海段(名, 坏).catch(() => undefined); };
    await expect(计公海时(() => Promise.all([晚起("计数"), 公海段("持有数", 坏)]), { 出 })).rejects.toThrow("x");
    await 稍后();
    await 稍后();
    expect(行).toHaveLength(0);
    await expect(计公海时(() => Promise.all([晚起("取段"), 公海段("计数", 坏)]), { 出 })).rejects.toThrow("x");
    await 稍后();
    await 稍后();
    expect(行).toHaveLength(1);
  });

  it("打日志出错不挡页面", async () => {
    expect(await 计公海时(async () => 3, { 出: () => { throw new Error("写不进"); } })).toBe(3);
    await 稍后();
  });

  it("两个请求交错跑，命中 / 未命中 / 作废各记各的", async () => {
    const 行: string[] = [];
    const 出 = (s: string) => 行.push(s);
    const 问 = (k: string) => 缓存分组数(k, [], async () => 1);
    await Promise.all([
      计公海时(async () => { 记公海标("能分配", true); await 问("甲"); await 稍后(); await 问("甲"); await 问("甲"); 记一次写库(); await 问("甲"); }, { 出 }),
      计公海时(async () => { await 问("乙"); }, { 出 }),
    ]);
    await 问("乙");
    await 稍后();
    const 数 = 行.map(读).sort((a, b) => a.能分配 - b.能分配).map(({ 命中, 未命中, 作废 }) => ({ 命中, 未命中, 作废 }));
    expect(数).toEqual([{ 命中: 0, 未命中: 1, 作废: 0 }, { 命中: 2, 未命中: 1, 作废: 1 }]);
  });
});
