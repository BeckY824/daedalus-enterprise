/** 分配动作的开机登记口（T-1798）：没登记时明白报错；登记后原样转给登记的函数 */
import { describe, expect, it, vi } from "vitest";
import { 固定分配动作, 登记分配动作, 超时转出, 定时分出去, 重复咨询转出, 重复咨询收回后分配, 重复咨询收回公海 } from "@/lib/biz-core/assign-enroll";

const 谁 = { id: "u" } as Parameters<typeof 超时转出>[1];

describe("分配动作登记口", () => {
  it("没登记：五个都抛明白的错，不当成功", async () => {
    固定分配动作(null);
    await expect(超时转出("t", 谁, "p", "a", [], "附")).rejects.toThrow("「超时转出」没接上");
    await expect(定时分出去("t", 谁, "p", null, "附")).rejects.toThrow("「定时分出去」没接上");
    await expect(重复咨询转出("t", 谁, "p", "a", "附")).rejects.toThrow("「重复咨询转出」没接上");
    await expect(重复咨询收回后分配("t", 谁, "p", "a", "附", true)).rejects.toThrow("「重复咨询收回后分配」没接上");
    await expect(重复咨询收回公海("t", "c", "因")).rejects.toThrow("「重复咨询收回公海」没接上");
  });

  it("登记后：参数和返回值原样", async () => {
    固定分配动作(null);
    const f = vi.fn(async () => ({ ok: true as const, 接手人: "甲" }));
    登记分配动作({ 定时分出去: f });
    expect(await 定时分出去("t", 谁, "p", null, "附", true)).toEqual({ ok: true, 接手人: "甲" });
    expect(f).toHaveBeenCalledWith("t", 谁, "p", null, "附", true);
  });

  it("页面动作文件加载即登记原函数", async () => {
    固定分配动作(null);
    await import("@/app/(app)/leads/assign-actions");
    await import("@/app/(app)/customers/pool-actions");
    const 表 = (globalThis as unknown as { __assignActions: Record<string, unknown> }).__assignActions;
    expect(Object.keys(表).sort()).toEqual(["超时转出", "定时分出去", "重复咨询转出", "重复咨询收回后分配", "重复咨询收回公海"].sort());
  });
});
