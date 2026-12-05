import { describe, it, expect } from "vitest";
import { 补停用成员选项 } from "@/lib/enterprise-import/member-options";

const 选项 = [{ value: "", label: "用默认负责人" }, { value: "u1", label: "在职甲" }];
const 全名 = { u1: "在职甲", u2: "停用乙" };

describe("导入对照表成员下拉补停用成员", () => {
  it("当前值是停用成员：补一项「名字（已停用）」且不可选，不露 id", () => {
    const r = 补停用成员选项(选项, "u2", 全名);
    expect(r.at(-1)).toEqual({ value: "u2", label: "停用乙（已停用）", disabled: true });
    expect(r.at(-1)!.label).not.toContain("u2");
  });
  it("当前值在选项里 / 空值 / 查不到名字：原样返回", () => {
    expect(补停用成员选项(选项, "u1", 全名)).toBe(选项);
    expect(补停用成员选项(选项, "", 全名)).toBe(选项);
    expect(补停用成员选项(选项, null, 全名)).toBe(选项);
    expect(补停用成员选项(选项, "u9", 全名)).toBe(选项);
  });
  it("在职但不能当负责人的人：全部成员名里没有他（只放已停用），不补项", () => {
    const 只含停用 = { u2: "停用乙" };
    expect(补停用成员选项(选项, "u3", 只含停用)).toBe(选项);
  });
});
