/** 「往前 N 天都查不到」的 N 跟 fx/pairs.ts 的 最多往前天数 走，不在文案里写死（审后修 4） */
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/fx/pairs", () => ({ 最多往前天数: 7 }));
import { 取不到话 } from "@/packs/finance/lib/order-fx";

describe("取不到话：no_quote_in_window", () => {
  it("天数取自常量", () => {
    expect(取不到话("no_quote_in_window")).toContain("往前 7 天");
    expect(取不到话("no_quote_in_window", "手填")).toBe("往前 7 天都查不到这个币种的中间价，请手填");
  });
});
