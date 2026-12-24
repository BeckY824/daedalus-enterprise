import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { 占比字, 瀑布图例行高, 瀑布图例最多行, 瀑布图例间距, 瀑布网格顶, 瀑布最小柱, 千分 } from "@/app/(app)/overview/data-fmt";

const 读 = (f: string) => readFileSync(join(process.cwd(), "src/app/(app)/overview", f), "utf8");

describe("复盘数据页 D4 守卫", () => {
  it("线索瀑布 grid.top ≥ 图例高度 + 24，且 LeadWaterfall 用的就是它", () => {
    expect(瀑布网格顶).toBeGreaterThanOrEqual(瀑布图例行高 * 瀑布图例最多行 + 24);
    expect(瀑布图例间距).toBeGreaterThanOrEqual(24);
    const src = 读("LeadWaterfall.tsx");
    expect(src).toMatch(/grid:\s*\{[^}]*top:\s*瀑布网格顶/);
    expect(src).toMatch(/barMinHeight:\s*瀑布最小柱/);
    expect(瀑布最小柱).toBeGreaterThanOrEqual(6);
  });

  it("15 阶段柱图：0 个的阶段也写「0」标签（含「签订合同 0」）", () => {
    const src = 读("ProjectStatsView.tsx");
    expect(src).not.toMatch(/p\.value \? String\(p\.value\) : ""/);
    // T-1108：图上的数统一带千分位；0 照样写出「0」
    expect(src).toMatch(/formatter: \(p: \{ value: number \}\) => 千分\(p\.value\)/);
    expect(千分(0)).toBe("0");
  });

  it("按负责人（现在）表有且只有一列定了默认排序箭头：订单金额 ↓", () => {
    const src = 读("ProjectStatsView.tsx");
    const 现在 = src.slice(src.indexOf("export function ProjectNowView"), src.indexOf("export function ProjectPeriodView"));
    expect(现在.match(/defaultSortOrder/g)).toHaveLength(1);
    expect(现在).toMatch(/title: "订单金额"[^\n]*defaultSortOrder: "descend"/);
    const 段 = src.slice(src.indexOf("export function ProjectPeriodView"));
    expect(段.match(/defaultSortOrder/g)).toHaveLength(1);
  });

  it("口径胶囊：已排除历史导入与外币未换汇合成一颗，不再各占一行", () => {
    const src = 读("ProjectStatsView.tsx");
    expect(src).not.toContain("<外币提示");
    expect(src).not.toContain("<已排除提示");
    expect(src.match(/<口径胶囊/g)).toHaveLength(2);
  });

  it("占比字：一位小数，总数 0 写「—」", () => {
    expect(占比字(767, 1000)).toBe("76.7%");
    expect(占比字(1, 0)).toBe("—");
  });
});
