/**
 * 公海后到的数的两把键（1214A-06 返工）：总键带「是不是默认排序」。
 * 「公海按业务线」开着时，按字段排序别线行整个不出，总数跟着变：默认 ↔ 非默认换排序时总键要变（不显示旧总数），非默认之间互换、翻页不变。
 */
import { describe, it, expect } from "vitest";
import { 公海计数键, 读公海页筛 } from "@/lib/enterprise/pool-page-filters";
import { 默认排序 } from "@/lib/enterprise/unified-pool";

const 键 = (sp: Record<string, string>) => 公海计数键(读公海页筛(sp));

describe("公海计数键", () => {
  it("默认排序 ↔ 非默认：总键变、池键不变", () => {
    const 默认 = 键({});
    const 跟进 = 键({ sort: "follow" });
    expect(跟进.总).not.toBe(默认.总);
    expect(跟进.池).toBe(默认.池);
  });
  it("地址里显式写默认排序，和不写一样（读公海页筛 只留非默认）", () => {
    expect(键({ sort: 默认排序 })).toEqual(键({}));
  });
  it("非默认排序之间互换：总键、池键都不变（不闪）", () => {
    expect(键({ sort: "created" })).toEqual(键({ sort: "follow" }));
  });
  it("别的筛选变仍按原来的算：换池、换入池方式总键变，只换入池方式池键不变", () => {
    const 底 = 键({});
    expect(键({ attr: "线索池" }).总).not.toBe(底.总);
    expect(键({ attr: "线索池" }).池).toBe(底.池);
    expect(键({ keyword: "x" }).池).not.toBe(底.池);
  });
});
