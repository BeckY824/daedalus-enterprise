/**
 * UI-08 2-二-1c（T-0167）：列表 ⇄ 看板来回快切，上一轮没跑完的动画 transform 会算进「新」位置。
 * 放变形先把这些动画撤掉再量位置；这里用假元素验顺序：撤销必须在读 getBoundingClientRect（新位置）之前。
 */
import { afterEach, expect, it, vi } from "vitest";
import { 放变形 } from "@/app/(app)/projects/view-morph";

afterEach(() => vi.unstubAllGlobals());

it("放变形：量新位置之前先 cancel 元素上没跑完的动画", () => {
  const 顺序: string[] = [];
  const 矩形 = { left: 0, top: 10, right: 100, bottom: 40 } as DOMRect;
  const 件 = {
    dataset: { rowKey: "c1" },
    getBoundingClientRect: () => { 顺序.push("量"); return 矩形; },
    getAnimations: () => [{ cancel: () => 顺序.push("撤") }],
    animate: () => { 顺序.push("放"); },
  };
  const 根 = { querySelectorAll: () => [件] } as unknown as HTMLElement;
  vi.stubGlobal("window", { innerHeight: 900, innerWidth: 1400 });
  vi.stubGlobal("document", { documentElement: {} });
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "ease" }));
  const 起 = new Map([["c1", { left: 0, top: 50, right: 100, bottom: 80 } as DOMRect]]);
  expect(放变形(根, 起, 0.3)).toBe(true);
  // 先量一次（筛视口内的件）→ 撤 → 再量新位置 → 放
  expect(顺序.indexOf("撤")).toBeGreaterThan(-1);
  expect(顺序.slice(顺序.indexOf("撤") + 1)).toEqual(["量", "放"]);
});
