import { describe, expect, it } from "vitest";
import { companyInitial, initial, 首字符 } from "@/lib/utils";

const 码点数 = (s: string) => Array.from(s).length;
const 无孤立代理 = (s: string) => !/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s);

describe("头像首字按码点取，不切开代理对", () => {
  it("initial：首字是扩展汉字 → 返回完整字符", () => {
    const r = initial("𠮷张");
    expect(r).toBe("𠮷");
    expect(码点数(r)).toBe(1);
    expect(无孤立代理(r)).toBe(true);
  });
  it("initial：首字是 emoji（无汉字）→ 返回完整 emoji", () => {
    const r = initial("😀Tom");
    expect(r).toBe("😀");
    expect(码点数(r)).toBe(1);
    expect(无孤立代理(r)).toBe(true);
  });
  it("initial：普通中文取首字、英文取首字母大写、空串给 ?", () => {
    expect(initial("张三")).toBe("张");
    expect(initial("alice")).toBe("A");
    expect(initial("")).toBe("?");
  });
  it("companyInitial：首字是扩展汉字 / emoji → 完整字符", () => {
    for (const [名, 期望] of [["𠮷野有限公司", "𠮷"], ["😀Shop", "😀"]] as const) {
      const r = companyInitial(名);
      expect(r).toBe(期望);
      expect(码点数(r)).toBe(1);
      expect(无孤立代理(r)).toBe(true);
    }
  });
  it("companyInitial：普通中文、英文", () => {
    expect(companyInitial("北京华信有限公司")).toBe("华");
    expect(companyInitial("acme ltd")).toBe("A");
    expect(companyInitial("")).toBe("?");
  });
  it("首字符：emoji / 扩展汉字 / 空串", () => {
    expect(首字符("😀x")).toBe("😀");
    expect(首字符("𠮷x")).toBe("𠮷");
    expect(首字符("")).toBe("");
  });
});
