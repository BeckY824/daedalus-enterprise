/** 合同口（T-1707 戊）：没装财务时各口回固定值、不调包里代码；装着时原样转调、错误原样抛出 */
import { describe, expect, it, vi } from "vitest";
import { 合同口of } from "@/packs/contract-steps";

const 假 = vi.hoisted(() => new Map<string, ReturnType<typeof vi.fn>>());
const 造 = vi.hoisted(() => (...名们: string[]) => Object.fromEntries(名们.map((n) => { const f = vi.fn(); 假.set(n, f); return [n, f]; })));
vi.mock("@/lib/project/finance-board/price-db", () => 造("查低价"));
vi.mock("@/lib/project/finance-board/stage-db", () => 造("调平付款阶段", "后来签过加款"));
vi.mock("@/lib/project/finance-board/change-guard", () => 造("要走改合同", "拒补话", "是补零", "取消不补零", "记补零"));
vi.mock("@/lib/project/finance-board/contract-change-db", () => 造("能发起"));
vi.mock("@/lib/project/commission-formula-autofix", () => 造("公式补齐补固定"));
vi.mock("@/lib/project/finance-board/invoice-ask-taken", () => 造("告诉接手人退回的开票", "收回接手退回开票"));

type 任意口 = Record<string, (...参: unknown[]) => unknown>;
const 参 = [1, 2, 3, 4, 5];
const 做完 = undefined;
const 没装回: Record<string, unknown> = {
  能发起: false, 查低价: null, 后来签过加款: false, 要走改合同: false, 拒补话: "", 是补零: false, 取消不补零: false, 记补零: null, 公式补齐补固定: null,
  调平付款阶段: 做完, 告诉接手人退回的开票: 做完, 收回接手退回开票: 做完,
};

describe("合同口", () => {
  it("口和包里的函数一一对上", () => {
    expect(Object.keys(合同口of()).sort()).toEqual([...Object.keys(没装回), "有改合同"].sort());
    expect([...假.keys()].sort()).toEqual(Object.keys(没装回).sort());
  });

  it("没装财务：回固定值，不调包里代码（合同卡不出「改合同」）", async () => {
    const 口 = 合同口of(() => false) as unknown as 任意口;
    expect(口.有改合同()).toBe(false);
    for (const [名, 值] of Object.entries(没装回)) {
      expect(await 口[名](...参), 名).toBe(值 === null || typeof 值 !== "object" ? 值 : undefined);
      expect(假.get(名), 名).not.toHaveBeenCalled();
    }
  });

  it("装着：参数原样传、返回原样给、错误原样抛出；问的是财务", async () => {
    const 问 = vi.fn(() => true);
    const 口 = 合同口of(问) as unknown as 任意口;
    expect(口.有改合同()).toBe(true);
    for (const 名 of Object.keys(没装回)) {
      const f = 假.get(名)!;
      f.mockReturnValueOnce("回");
      const 得 = await 口[名](...参);
      expect(f, 名).toHaveBeenLastCalledWith(...参);
      expect(得, 名).toBe(没装回[名] === 做完 && 名 in 没装回 ? undefined : "回");
      const 错 = new Error(名);
      f.mockImplementationOnce(() => { throw 错; });
      await expect((async () => 口[名](...参))(), 名).rejects.toBe(错);
    }
    expect(问.mock.calls.every((c) => (c as unknown[])[0] === "财务")).toBe(true);
  });
});
