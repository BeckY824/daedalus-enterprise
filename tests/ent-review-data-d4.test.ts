import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { 占比字, 千分 } from "@/app/(app)/overview/data-fmt";

const 读 = (f: string) => readFileSync(join(process.cwd(), "src/app/(app)/overview", f), "utf8");

describe("复盘数据页 D4 守卫", () => {
  it("线索瀑布、各进程不再画 echarts：图例是一行 HTML，小值有最小长度", () => {
    for (const f of ["LeadWaterfall.tsx", "ProjectStatsView.tsx", "ProjectFunnel.tsx"]) expect(读(f)).not.toMatch(/echarts|<Chart\b/);
    expect(readFileSync(join(process.cwd(), "src/app/styles/06-visual-system.css"), "utf8")).toMatch(/\.wf-seg \{ width: max\(6px,/);
  });

  it("15 阶段：0 个的阶段也写「0」（含「签订合同 0」）", () => {
    expect(读("ProjectStatsView.tsx")).toContain('<b className="wf-n">{千分(n.count)}</b>');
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
