/** 站内通知往外推的插口（T-1713）：飞书那几个函数换成假的，不碰库、不发消息。 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const 台 = vi.hoisted(() => ({ 记: [] as unknown[][], 开: true, 库: [] as unknown[], 取过: 0 }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({
  get 推通知们() { 台.取过++; return async (...a: unknown[]) => { 台.记.push(["几条", ...a]); }; },
  get 推汇总() { 台.取过++; return async (...a: unknown[]) => { 台.记.push(["汇总", ...a]); }; },
  get 飞书推送开着() { 台.取过++; return async () => 台.开; },
}));
vi.mock("@/lib/prisma", () => ({ prisma: { entNotice: { updateMany: async (a: unknown) => { 台.库.push(a); return { count: 1 }; } } } }));

import { 推通知们, 推汇总, 外推开着 } from "@/packs/push";
import type { 外推 } from "@/lib/pack-slots";

const 加载时取过 = 台.取过;
const 消息 = { 标题: "题", 正文: "文", 链接: null };
const 没装 = () => false;

beforeEach(() => { 台.记 = []; 台.库 = []; 台.开 = true; });

describe("往外推", () => {
  it("加载时不取飞书的值", () => {
    expect(加载时取过).toBe(0);
  });

  it("飞书装着：条数、汇总、种类、先后原样递过去", async () => {
    await 推通知们(["a", "b"]);
    await 推汇总("u", ["c", "d"], 消息, "某种");
    await 推汇总("u", ["e"], 消息);
    expect(台.记).toEqual([["几条", ["a", "b"]], ["汇总", "u", ["c", "d"], 消息, "某种"], ["汇总", "u", ["e"], 消息, undefined]]);
    expect(台.库).toEqual([]);
  });

  it("开关照飞书的回", async () => {
    expect(await 外推开着()).toBe(true);
    台.开 = false;
    expect(await 外推开着()).toBe(false);
  });

  it("没装：不推、不报错，待推的行记没推", async () => {
    await 推通知们(["a"], { 装: 没装 });
    await 推汇总("u", ["b", "c"], 消息, undefined, { 装: 没装 });
    expect(await 外推开着({ 装: 没装 })).toBe(false);
    expect(台.记).toEqual([]);
    expect(台.库).toMatchObject([
      { where: { id: { in: ["a"] }, feishuStatus: "待推" }, data: { feishuStatus: "没推" } },
      { where: { id: { in: ["b", "c"] }, feishuStatus: "待推" }, data: { feishuStatus: "没推" } },
    ]);
  });

  it("停付费停了飞书：和没装一样不推，待推的行记没推；续上照推（T-1813）", async () => {
    vi.stubEnv("CRM_PACKS_PAUSED", "飞书");
    try {
      await 推通知们(["a"]);
      await 推汇总("u", ["b"], 消息);
      expect(await 外推开着()).toBe(false);
      expect(台.记).toEqual([]);
      expect(台.库).toHaveLength(2);
    } finally {
      vi.stubEnv("CRM_PACKS_PAUSED", "");
    }
    await 推通知们(["c"]);
    expect(台.记).toEqual([["几条", ["c"]]]);
  });

  it("空批什么都不做", async () => {
    await 推通知们([], { 装: 没装 });
    await 推汇总("u", [], 消息);
    expect([台.记, 台.库]).toEqual([[], []]);
  });

  it("挂两项、第一项抛错：第二项照推，调用方不受影响", async () => {
    const 坏 = async () => { throw new Error("假故障"); };
    const 好: string[] = [];
    const 表: 外推[] = [
      { 包: "飞书", 开着: async () => false, 推几条: 坏, 推汇总: 坏 },
      { 包: "飞书", 开着: async () => true, 推几条: async () => { 好.push("几条"); }, 推汇总: async () => { 好.push("汇总"); } },
    ];
    await expect(推通知们(["a"], { 表 })).resolves.toBeUndefined();
    await expect(推汇总("u", ["a"], 消息, undefined, { 表 })).resolves.toBeUndefined();
    expect(好).toEqual(["几条", "汇总"]);
    expect(await 外推开着({ 表 })).toBe(true);
  });
});
