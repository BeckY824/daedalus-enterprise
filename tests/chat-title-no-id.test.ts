import { describe, expect, it } from "vitest";
import { 标题去ID, 标题里的id片段, 看不到的叫法 } from "@/lib/chat-title";

const 名 = new Map([["cmw8nn0xk3a7b9d2e4f6g8h1j", "示例客户甲"], ["cmw8nn0x", "示例客户甲"]]);
const 查 = (片: string) => 名.get(片);

describe("对话标题不露数据库 ID", () => {
  it("含完整 cuid：换成客户显示名", () => {
    expect(标题去ID("查 cmw8nn0xk3a7b9d2e4f6g8h1j 的情况", 查)).toBe("查 示例客户甲 的情况");
  });
  it("被截断的 cuid 前缀（带省略号）：换成客户显示名，省略号一并去掉", () => {
    expect(标题去ID("线索 · cmw8nn0x…", 查)).toBe("线索 · 示例客户甲");
  });
  it("本人看不到 / 查不到：写「某位客户」", () => {
    expect(标题去ID("看看 cmzzzzzz1234abcd", 查)).toBe(`看看 ${看不到的叫法}`);
    expect(看不到的叫法).toBe("某位客户");
  });
  it("不含 cuid 的原样返回（含 customer 这类英文词、纯字母串）", () => {
    for (const t of ["今天该跟谁", "customer compare list", "新对话", "Q3 回款 12 万"]) expect(标题去ID(t, 查)).toBe(t);
    expect(标题里的id片段("今天该跟谁")).toEqual([]);
  });
  it("提取片段不带省略号并去重", () => {
    expect(标题里的id片段("cmw8nn0x… 和 cmw8nn0x")).toEqual(["cmw8nn0x"]);
  });
});
