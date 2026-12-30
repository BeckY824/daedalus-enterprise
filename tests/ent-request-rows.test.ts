import { describe, expect, it, vi } from "vitest";

// vitest 里 react cache 是直通的，换成真的按参数记（等于一直在同一次打开里）
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  cache: (fn: (...a: unknown[]) => unknown) => {
    const 根 = new Map<unknown, unknown>();
    return (...a: unknown[]) => {
      let n = 根;
      for (const k of a) n = (n.get(k) ?? n.set(k, new Map()).get(k)) as Map<unknown, unknown>;
      return n.get("值") ?? n.set("值", fn(...a)).get("值");
    };
  },
}));
const 库 = vi.hoisted(() => ({ prisma: { 名: "默认" }, 范围: { 现: {} as object } }));
vi.mock("@/lib/prisma", () => ({ prisma: 库.prisma, defaultClient: {} }));
vi.mock("@/lib/team-scope", () => ({ 现在的限定: async () => 库.范围.现 }));

import { 全部里的一行, 范围里的一行 } from "@/lib/project/request-rows";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";

describe("同一次打开里按 id 取一行（T-1759）", () => {
  it("同一行只查一次；拿到的是复制件", async () => {
    const 查 = vi.fn(async () => ({ 成员: ["甲"], 时: new Date(0) }));
    const a = await 全部里的一行(库.prisma, "种", "p1", 查);
    a.成员.push("改过");
    const b = await 全部里的一行(库.prisma, "种", "p1", 查);
    expect(b).toEqual({ 成员: ["甲"], 时: new Date(0) });
    expect(查).toHaveBeenCalledTimes(1);
  });

  it("带范围和看全部查同一行，两次结果互不串（看不到的照旧看不到）", async () => {
    const 带范围 = {}, 全部 = {};
    库.范围.现 = 带范围;
    expect(await 范围里的一行(库.prisma, "种", "p2", async () => null)).toBeNull();
    库.范围.现 = 全部;
    expect(await 范围里的一行(库.prisma, "种", "p2", async () => ({ id: "p2" }))).toEqual({ id: "p2" });
    库.范围.现 = 带范围;
    expect(await 范围里的一行(库.prisma, "种", "p2", async () => ({ id: "串了" }))).toBeNull();
  });

  it("看已删里外各查各的", async () => {
    expect(await 全部里的一行(库.prisma, "种", "p3", async () => "没删的")).toBe("没删的");
    expect(await 看已删(() => 全部里的一行(库.prisma, "种", "p3", async () => "连回收站"))).toBe("连回收站");
  });

  it("事务里改完再读，读到新值", async () => {
    const tx = {};
    let 值 = 1;
    expect(await 全部里的一行(tx, "种", "p4", async () => 值)).toBe(1);
    值 = 2;
    expect(await 全部里的一行(tx, "种", "p4", async () => 值)).toBe(2);
    expect(await 范围里的一行(tx, "种", "p4", async () => 值)).toBe(2);
  });
});
