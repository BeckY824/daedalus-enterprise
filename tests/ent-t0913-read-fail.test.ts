/** T-0913：待确认录音读不出来要报出去（页面给重试），不能当成「没有」；没开通仍回空 */
import { expect, it, vi } from "vitest";

const 态 = vi.hoisted(() => ({ 开: true }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u1" }) }));
vi.mock("@/lib/enterprise/org", async (原) => ({ ...(await 原<object>()), 读组织: async () => ({}) }));
vi.mock("@/packs/coach/lib/recording-star", () => ({ 录音加精开着: () => 态.开, 查待确认: async () => { throw new Error("库读不到"); } }));

import { 读待确认录音 } from "@/packs/coach/ui/script-library/star-actions";

it("读取出错往外抛，不回空名单", async () => {
  await expect(读待确认录音()).rejects.toThrow("库读不到");
});

it("开关关着照旧回空名单", async () => {
  态.开 = false;
  await expect(读待确认录音()).resolves.toEqual([]);
});
