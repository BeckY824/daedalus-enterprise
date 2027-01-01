/** 页面动作登记口（T-1798）：没登记时写库动作要明白报错；登记后参数、返回值原样 */
import { afterAll, describe, expect, it, vi } from "vitest";
import { 登记页面动作, 页面动作 } from "@/lib/biz-core/page-acts";

const 假 = vi.fn(async (...a: unknown[]) => ({ ok: true as const, a }));
vi.mock("@/app/(app)/delete-requests/actions", () => ({ 申请删除: (...a: unknown[]) => 假(...a) }));

describe("页面动作登记口", () => {
  afterAll(async () => {
    vi.resetModules();
    await import("@/flows-boot/agent-page-acts");
  });

  it("开机登记过：走 vi.mock 的那个动作，参数、返回值原样", async () => {
    await expect(页面动作("申请删除")("customer", ["x"], "原因")).resolves.toEqual({ ok: true, a: ["customer", ["x"], "原因"] });
    expect(假).toHaveBeenCalledTimes(1);
  });

  it("没登记：抛一句说得清的错，不当成功", async () => {
    登记页面动作(null);
    await expect(页面动作("申请删除")("customer", ["x"], "原因")).rejects.toThrow("页面动作「申请删除」没接上");
    expect(假).toHaveBeenCalledTimes(1);
  });
});
