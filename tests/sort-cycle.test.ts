/** 表头 / 手机排序菜单共用的三态循环（lib/sort-cycle）：先点方向 → 反方向 → 回默认（null） */
import { describe, expect, it } from "vitest";
import { 下一序, 反向, type 排序态 } from "@/lib/sort-cycle";

describe("下一序", () => {
  it("先升的列：没排 → 升 → 降 → 回默认", () => {
    expect(下一序(null, "ascend")).toBe("ascend");
    expect(下一序("ascend", "ascend")).toBe("descend");
    expect(下一序("descend", "ascend")).toBeNull();
  });
  it("先降的列（转入时间、公海三列、默认降序的创建时间）：没排 → 降 → 升 → 回默认", () => {
    expect(下一序(null, "descend")).toBe("descend");
    expect(下一序("descend", "descend")).toBe("ascend");
    expect(下一序("ascend", "descend")).toBeNull();
  });
  it("默认先升；undefined 当没排", () => {
    expect(下一序(undefined)).toBe("ascend");
  });
  it("连点三次回到起点，任何一列都一样", () => {
    for (const 先 of ["ascend", "descend"] as const) {
      let 态: 排序态 = null;
      const 走: 排序态[] = [];
      for (let i = 0; i < 3; i++) { 态 = 下一序(态, 先); 走.push(态); }
      expect(走).toEqual([先, 反向(先), null]);
    }
  });
});
