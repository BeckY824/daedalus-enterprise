import { describe, expect, it } from "vitest";
import { 整批超上限话, 超了找谁话 } from "@/lib/project-core/db";

describe("超上限提示写清超了几个、找谁放宽（客户 11-29）", () => {
  it("整批超上限话：上限、现有、要领、还能领、超了几个、找系统管理员", () => {
    const 话 = 整批超上限话("张三", { 上限: 5, 有: 4 }, 3, "领");
    expect(话).toContain("持有上限 5 个");
    expect(话).toContain("名下现在有 4 个");
    expect(话).toContain("这次要领 3 个，最多还能领 1 个");
    expect(话).toContain("这次会超出 2 个");
    expect(话).toContain("请找系统管理员");
  });
  it("超了几个按 现有 + 要 - 上限", () => {
    expect(超了找谁话(1)).toContain("超出 1 个");
    expect(整批超上限话("李四", { 上限: 2, 有: 2 }, 1, "交接")).toContain("这次会超出 1 个");
  });
});
