/**
 * T-0440 Y6：飞书写入记号走全进程上下文。Next 按入口把同一个文件各载一份，直接 new AsyncLocalStorage 会变成几份，
 * 一旦载成两份，编号就静默记不上、第二次照写。这个用例会重载模块，所以单独成文件，不影响别的用例。
 */
import { describe, it, expect, vi } from "vitest";

describe("T-0440 Y6 记号全进程只有一份", () => {
  it("同一文件被载两份：两份读到同一个记号对象，一份里放的记号另一份读得到", async () => {
    const 甲 = await import("@/packs/feishu/lib/feishu-write-mark");
    vi.resetModules();
    const 乙 = await import("@/packs/feishu/lib/feishu-write-mark");
    expect(乙).not.toBe(甲);
    expect(乙.写入记号).toBe(甲.写入记号);
    const 读到 = await 甲.写入记号.run({ 入站id: "i", 用户id: "u", 令: "t" }, async () => 乙.写入记号.getStore());
    expect(读到).toEqual({ 入站id: "i", 用户id: "u", 令: "t" });
  });
});
