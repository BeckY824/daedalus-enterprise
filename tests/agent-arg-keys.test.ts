/** 写卡工具的参数键归一（lib/agent/arg-keys.ts）和出卡后回给模型的「已填 / 还缺」（project-proposals.ts 卡上实情）：纯函数，不连库 */
import { describe, it, expect } from "vitest";
import { 归一参数键, 参数键别名 } from "@/lib/agent/arg-keys";
import { 建议SCHEMAS } from "@/lib/agent/schemas";
import { 卡上实情, type 项目卡 } from "@/lib/agent/project-proposals";

const 每条 = Object.entries(参数键别名).flatMap(([工具, 表]) => Object.entries(表).flatMap(([中, 英们]) => 英们.map((英) => ({ 工具, 中, 英 }))));

describe("参数键归一", () => {
  it.each(每条)("$工具：$英 → $中，值原样；中英都给以中文为准；中文空着才看英文", ({ 工具, 中, 英 }) => {
    const 值 = [{ 任意: "值" }];
    expect(归一参数键(工具, { [英]: 值, reason: "r" })).toEqual({ [中]: 值, reason: "r" });
    expect(归一参数键(工具, { [中]: "中文的", [英]: "英文的" })).toEqual({ [中]: "中文的", [英]: "英文的" });
    for (const 空 of ["", " ", null, []]) expect(归一参数键(工具, { [中]: 空, [英]: "英文的" })).toEqual({ [中]: "英文的" });
  });

  it("名单里的中文键真有这个参数，英文写法不撞这个工具自己的参数，也不一词两用", () => {
    expect(每条.length).toBeGreaterThan(0);
    for (const [工具, 表] of Object.entries(参数键别名)) {
      const 参 = Object.keys(建议SCHEMAS[工具].properties ?? {});
      const 英 = Object.values(表).flat();
      for (const 中 of Object.keys(表)) expect(参, 工具).toContain(中);
      expect(英.filter((k) => 参.includes(k)), 工具).toEqual([]);
      expect(new Set(英).size, 工具).toBe(英.length);
    }
  });

  it("不在名单里的键不吞、不改；别的工具的 changes 不动；不改传进来的对象", () => {
    const 参 = { target: "下一步", 没见过的键: 1, foo: "x" };
    expect(归一参数键("propose_project_node", 参)).toEqual({ 目标: "下一步", 没见过的键: 1, foo: "x" });
    expect(参).toEqual({ target: "下一步", 没见过的键: 1, foo: "x" });
    const 客 = { id: "c", changes: { city: "杭州" } };
    expect(归一参数键("propose_customer_update", 客)).toEqual(客);
    expect(归一参数键("constructor", 客)).toEqual(客);
  });
});

describe("卡上实情", () => {
  const 底 = { id: "x", customerId: "", customerName: "", reason: "r", targetId: "p", targetName: "云帆一期" };
  it("落点已带好：写明到哪、还缺无", () => {
    const r = 卡上实情({ ...底, kind: "project_node", 目标: "下一步", 原因: "", 异常类别: "", 到: { phase: "线索", node: "线索验证" }, 从阶段: "线索" } as 项目卡);
    expect(r.还缺).toEqual([]);
    expect(r.话).toBe("卡上已填好：把项目「云帆一期」推到 线索·线索验证。还缺：无。回答里不要说卡上还要补什么。");
  });
  it("真缺的照列：推到订单没签约日期", () => {
    const r = 卡上实情({ ...底, kind: "project_node", 目标: "转订单", 原因: "", 异常类别: "", 到: { phase: "订单", node: "签约" }, 从阶段: "商机", 要签约日期: true } as 项目卡);
    expect(r.还缺).toEqual(["签约日期"]);
    expect(r.话).toContain("还缺：签约日期。");
  });
  it("几个候选：候选自带落点就只差选哪一个，不说差去哪一步", () => {
    const 候选 = ["甲", "乙"].map((名) => ({ id: 名, 名, 补: { 到: { phase: "线索", node: "线索验证" }, 从阶段: "线索" } }));
    expect(卡上实情({ ...底, targetId: "", targetName: "", kind: "project_node", 目标: "下一步", 原因: "", 异常类别: "", 候选 } as 项目卡).还缺).toEqual(["选哪一个"]);
  });
});
