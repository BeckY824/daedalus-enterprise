/** E-560 第 6 项：客户详情页计划块，别人名下的计划只读、淡显，标出负责人；自己的行为不变；系统管理员照旧能动 */
import { describe, expect, it } from "vitest";
import { 标计划归属, 计入待办数的计划 } from "@/lib/enterprise/plan-owner-view";

const 计划 = (id: string, ownerId: string) => ({ id, subject: `主题${id}`, ownerId });
const 人 = { 甲: { name: "甲", bizRole: "marketing_mgr" }, 乙: { name: "乙", bizRole: "sales" } };

describe("标计划归属", () => {
  it("自己的计划：不淡显、不加标签、可操作", () => {
    const [r] = 标计划归属([计划("1", "乙")], "乙", false, { 乙: 人.乙 });
    expect(r).toMatchObject({ 他人: false, 可操作: true, 标签: null });
  });
  it("别人名下的：淡显、只读、标「角色 · 某人的计划」", () => {
    const [r] = 标计划归属([计划("1", "甲")], "乙", false, { 甲: 人.甲 });
    expect(r).toMatchObject({ 他人: true, 可操作: false, 标签: "市场管理 · 甲的计划" });
  });
  it("系统管理员：仍标出是谁的、仍淡显，但操作权限照旧", () => {
    const [r] = 标计划归属([计划("1", "甲")], "乙", true, { 甲: 人.甲 });
    expect(r).toMatchObject({ 他人: true, 可操作: true, 标签: "市场管理 · 甲的计划" });
  });
  it("查不到负责人或没业务角色：只写「某人的计划」，不崩", () => {
    const [a, b] = 标计划归属([计划("1", "丙"), 计划("2", "丁")], "乙", false, { 丁: { name: "丁", bizRole: null } });
    expect(a.标签).toBe("其他人的计划");
    expect(b.标签).toBe("丁的计划");
  });
  it("待办数只数自己的：别人的仍在列表里但不进数；系统管理员也只数本人的", () => {
    const 全 = [计划("1", "乙"), 计划("2", "甲"), 计划("3", "甲")];
    const 普通 = 标计划归属(全, "乙", false, 人);
    expect(普通).toHaveLength(3);
    expect(计入待办数的计划(普通).map((p) => p.id)).toEqual(["1"]);
    expect(计入待办数的计划(标计划归属(全, "乙", true, 人)).map((p) => p.id)).toEqual(["1"]);
  });
});
