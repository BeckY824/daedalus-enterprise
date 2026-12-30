/** 包和包之间走底座（解耦，T-1706、T-1713）：看板问教练、财务推通知 */
import { describe, expect, it, vi } from "vitest";

const 假 = vi.hoisted(() => ({ 主题: vi.fn(), 推: vi.fn() }));
vi.mock("@/packs/coach/lib/coach-topic-db", () => ({ 复盘主题of: 假.主题 }));
vi.mock("@/packs/push", () => ({ 推通知们: 假.推 }));

import { 教练主题口of } from "@/packs/coach-topics";
import { 复盘主题of } from "@/lib/enterprise/review-topics";
import { 推通知们 } from "@/lib/enterprise/push-out";

describe("包和包之间走底座", () => {
  it("没装教练：主题一条也没有，不去查", async () => {
    expect(await 教练主题口of(() => false).复盘主题of({ id: "u" } as never, undefined, { 范围: "all" })).toEqual({ 总数: 0, 页: 1, 行: [] });
    expect(假.主题).not.toHaveBeenCalled();
  });
  it("装着：参数原样转", async () => {
    假.主题.mockResolvedValueOnce("回");
    const 参 = [{ id: "u" }, ["a"], { 范围: "wait", 页: 2 }] as never as Parameters<typeof 复盘主题of>;
    expect(await 复盘主题of(...参)).toBe("回");
    expect(假.主题).toHaveBeenCalledWith(...参);
  });
  it("发货推通知走总的推送口", async () => {
    await 推通知们(["n1"]);
    expect(假.推).toHaveBeenCalledWith(["n1"]);
  });
});
