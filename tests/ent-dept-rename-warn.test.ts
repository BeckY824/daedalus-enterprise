/** B-09：改部门名前的提醒（旧名是线索分配按名兜底在用的才提醒；只提醒，兜底逻辑不动） */
import { describe, expect, it } from "vitest";
import { 改名兜底提醒 } from "@/lib/enterprise/assign-line";

describe("改名兜底提醒", () => {
  it("营销企划部、带「档口」的部门改成别的名字：有提醒", () => {
    expect(改名兜底提醒("营销企划部", "市场部")).toContain("需要联系我们");
    expect(改名兜底提醒("义乌档口", "义乌一组")).toContain("档口整组不进自动分配");
  });
  it("改名后还带同一个字、别的部门、没变：不提醒", () => {
    expect(改名兜底提醒("营销企划部", "营销企划部（新）")).toBeNull();
    expect(改名兜底提醒("义乌档口", "义乌档口二组")).toBeNull();
    expect(改名兜底提醒("内贸一组", "内贸二组")).toBeNull();
    expect(改名兜底提醒("营销企划部", "营销企划部")).toBeNull();
  });
});
