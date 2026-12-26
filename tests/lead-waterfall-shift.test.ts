import { expect, it } from "vitest";
import { 错开 } from "@/app/(app)/overview/LeadWaterfall";

it("瀑布里紧挨的小段错开摆，大段不动", () => {
  expect(错开([0.9, 0.001, 0.004])).toEqual([0, -7, 0]); // 前面有大段：往左让，不顶到行尾的数
  expect(错开([0.001, 0.002, 0.9])).toEqual([0, 7, 0]); // 前面没有：往右排
  expect(错开([0.4, 0.001, 0.4, 0.001])).toEqual([0, 0, 0, 0]); // 不挨着就不挪
});
