/**
 * 企业版「客户背调」总开关：没存过设置 = 关（12-02 Z12：默认关；系统管理员打开后才可用）
 *   读不到 / 存了别的形状 / 存了关 = 关；只有明确存了 开:true 才算开；设了再读回来一致
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const 存 = new Map<string, unknown>();
vi.mock("@/lib/settings", () => ({
  getSetting: async (k: string) => (存.has(k) ? 存.get(k) : null),
  setSetting: async (k: string, v: unknown) => void 存.set(k, v),
}));

import { 客户背调开着, 设客户背调, 背调未开话 } from "@/lib/research/ent-switch";

beforeEach(() => 存.clear());

describe("客户背调开关默认关", () => {
  it("没存过设置 = 关", async () => {
    expect(await 客户背调开着()).toBe(false);
  });
  it.each([[{}], [{ 开: "true" }], [{ 开: 1 }], [{ 开: false }], [null], ["开"]])("存了 %j 也算关", async (v) => {
    存.set("entResearchOn", v);
    expect(await 客户背调开着()).toBe(false);
  });
  it("设开 → 开；再设关 → 关", async () => {
    await 设客户背调(true);
    expect(await 客户背调开着()).toBe(true);
    await 设客户背调(false);
    expect(await 客户背调开着()).toBe(false);
  });
  it("关着时的话是「背调未开启」", () => {
    expect(背调未开话).toBe("背调未开启");
  });
});
