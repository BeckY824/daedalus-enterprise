import { describe, expect, it } from "vitest";
import { 排段 } from "@/packs/board/ui/overview/LeadWaterfall";

/** 每段都看得见、谁也不盖谁、不出条尾 */
const 查 = (数们: number[], 底: number, 合计: number, 宽: number) => {
  const 段 = 排段(数们, 底, 合计, 宽);
  段.forEach((d, i) => {
    expect(d.宽).toBeGreaterThanOrEqual(6 - 1e-6);
    if (i) expect(d.x).toBeGreaterThanOrEqual(段[i - 1].x + 段[i - 1].宽 + 2 - 1e-6);
  });
  expect(段[0].x).toBeGreaterThanOrEqual(0);
  expect(段.at(-1)!.x + 段.at(-1)!.宽).toBeLessThanOrEqual(宽 + 1e-6);
  return 段;
};

describe("线索瀑布每段的位置", () => {
  // 311 / 269 / 161 = 1440、1280、手机 390 量到的条宽
  it.each([311, 269, 161])("条宽 %i：大段后面跟几个小段、前一段只占 2%–5%、全是小段在条尾", (宽) => {
    查([600, 60, 20, 6, 5], 0, 998, 宽);
    查([90, 20, 6, 1, 2], 700, 998, 宽);
    查([40, 12, 4, 1, 2], 819, 998, 宽); // 停在这里 40 个，后面四个小段
    查([5, 1, 1, 1, 1, 1], 952, 962, 宽); // 最后一行六种都很小，也不顶到行尾的数
  });
  it("数大的段更宽；宽够时就是按比例", () => {
    const 段 = 查([400, 200], 0, 1000, 300);
    expect(段.map((d) => Math.round(d.宽))).toEqual([118, 58]);
    const 挤 = 查([40, 12, 4, 1, 2], 819, 998, 269);
    expect(挤[0].宽).toBeGreaterThanOrEqual(挤[1].宽);
  });
});
