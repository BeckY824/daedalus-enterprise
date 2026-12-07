import { describe, it, expect } from "vitest";
import { 已立项天数 } from "@/lib/project/project-fields";
import { 停留字 } from "@/app/(app)/projects/[id]/ProjectStages";

/** 客户详情二轮（12-07）：当前节点停留天数按自然日数，时钟由参数注入，期望值跟着输入日期算 */
describe("节点停留天数", () => {
  const 进 = new Date(2031, 2, 10, 23, 30);
  const 过 = (天: number) => new Date(2031, 2, 10 + 天, 0, 5);
  it.each([0, 1, 3, 40])("进节点后第 %i 天", (天) => {
    expect(已立项天数(进, 过(天))).toBe(天);
  });
  it("时钟早于起点不出负数", () => expect(已立项天数(进, 过(-2))).toBe(0));
  it("文案", () => {
    expect(停留字(0)).toBe("今天刚进");
    expect(停留字(5)).toBe("已停留 5 天");
  });
});
