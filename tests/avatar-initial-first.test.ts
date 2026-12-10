import { describe, expect, it } from "vitest";
import { initial } from "@/lib/utils";

describe("头像取首字（12-07：不再取末尾字母）", () => {
  it("中文、中英混写取第一个汉字", () => {
    expect(initial("张三")).toBe("张");
    expect(initial("印度Ajesh")).toBe("印");
  });
  it("英文取首字母大写，数字开头取数字", () => {
    expect(initial("ajesh kumar")).toBe("A");
    expect(initial("3M 中国")).toBe("3");
  });
  it("带「|」等前导符号 / 空格先去掉", () => {
    expect(initial("| 张三")).toBe("张");
    expect(initial("  ｜·Bob")).toBe("B");
    expect(initial("【重点】李四")).toBe("重");
  });
  it("空名 / 只有符号给 ?", () => {
    expect(initial("")).toBe("?");
    expect(initial("  | ")).toBe("?");
  });
});
