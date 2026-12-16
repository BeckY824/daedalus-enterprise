/**
 * 232-7：推进弹窗取消后的话：告诉人「再推一次，在弹出的框里填」，不再让人跑回详情页。
 */
import { describe, expect, it, vi } from "vitest";
import { 进订单要签约日期话 } from "@/lib/project/sign-date";

const 弹 = vi.hoisted(() => ({ 点: "cancel" as "cancel" | "ok", 次数: 0 }));
vi.mock("antd", () => ({ Modal: { confirm: (o: { onOk: () => unknown; onCancel: () => void }) => { 弹.次数++; if (弹.点 === "cancel") o.onCancel(); } } }));
vi.mock("@/components/BusinessDatePicker", () => ({ default: () => null }));
const 原 = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("../src/app/(app)/projects/actions", () => ({ 改项目节点: 原.fn }));

describe("取消推进弹窗", () => {
  it("缺签约日期 → 弹窗 → 取消：回「再推一次，在弹出的框里填」，不再写「打开项目详情」", async () => {
    const { 改项目节点 } = await import("../src/app/(app)/projects/sign-date-prompt");
    const { 取消推进话 } = await import("@/lib/project/sign-date");
    原.fn.mockResolvedValue({ ok: false, error: 进订单要签约日期话 });
    const r = await 改项目节点("p1", { phase: "订单", node: "生产备货" });
    expect(弹.次数).toBe(1);
    expect(r).toEqual({ ok: false, error: 取消推进话 });
    expect(取消推进话).not.toContain("项目详情");
    expect(取消推进话).toContain("弹出的框");
  });
  it("别的错误原样返回、不弹窗", async () => {
    const { 改项目节点 } = await import("../src/app/(app)/projects/sign-date-prompt");
    弹.次数 = 0;
    原.fn.mockResolvedValue({ ok: false, error: "别的错" });
    expect(await 改项目节点("p1", { phase: "订单", node: "x" })).toEqual({ ok: false, error: "别的错" });
    expect(弹.次数).toBe(0);
  });
});
