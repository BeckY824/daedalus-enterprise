/**
 * 主管工作台「我带的人」跟混合链（1212A 第 3 列小修 1）：实线 + 虚线逐级往下都算，和 07 / 12 的「全部下级」同一处判定。
 * 纯函数用例，组织在内存里造，不碰库、不用时钟。
 *
 * 图（实线 -> 、虚线 ~>）：
 *   A -> B -> K（B 的实线下属，A 的下级）；B ~> C（混合链，原来少显示）
 *   A -> G；A ~> D；D -> E；E ~> F（混合链第二跳）；H 无关人
 *   M（市场管理）挂在 B 的虚线下：不是销售 / 销售管理，不算「带的人」
 */
import { describe, it, expect } from "vitest";
import { 建组织 } from "@/lib/project-core/org-core";
import { 我带的人 } from "@/packs/coach/lib/coach-desk";

process.env.CRM_ENTERPRISE = "1";
type 成 = { userId: string; deptId: null; bizRole: string; line: string | null; managerId: string | null; dottedManagerId: string | null };
const 员 = (userId: string, bizRole: string, o: { 实?: string; 虚?: string } = {}): 成 => ({ userId, deptId: null, bizRole, line: null, managerId: o.实 ?? null, dottedManagerId: o.虚 ?? null });
const 号 = (id: string) => ({ id, role: "SALES", active: true });
const 造 = (成们: 成[]) => 建组织(成们.map((m) => 号(m.userId)), 成们, []);
const 基础 = [
  员("A", "sales_mgr"), 员("B", "sales", { 实: "A" }), 员("K", "sales", { 实: "B" }), 员("C", "sales", { 虚: "B" }), 员("G", "sales", { 实: "A" }),
  员("D", "sales", { 虚: "A" }), 员("E", "sales", { 实: "D" }), 员("F", "sales", { 虚: "E" }), 员("H", "sales"), 员("M", "marketing_mgr", { 虚: "B" }),
];
const org = 造(基础);
const 谁 = (id: string) => ({ id, role: "SALES" });
const 看 = (id: string) => Object.fromEntries(我带的人(谁(id), org).sort((a, b) => a.id.localeCompare(b.id)).map((x) => [x.id, x.来源]));

describe("我带的人：混合链", () => {
  it("销售管理 A：实线逐级、虚线、混合链（实线下属的虚线下属、虚线下属的实线下属的虚线下属）都在", () => {
    expect(看("A")).toEqual({ B: "直属", G: "直属", K: "下级", C: "虚线", D: "虚线", E: "虚线", F: "虚线" });
  });
  it("混合链里不是销售 / 销售管理的人（市场管理）不算；无关人、自己不算", () => {
    const r = 看("A");
    expect(r.M).toBeUndefined();
    expect(r.H).toBeUndefined();
    expect(r.A).toBeUndefined();
  });
  it("B 的下属：实线 K + 虚线 C；最下级没有带的人", () => {
    expect(看("B")).toEqual({ K: "直属", C: "虚线" });
    expect(看("F")).toEqual({});
  });
  it("实线链上又被虚线管着的人，来源仍按直属 / 下级（直属优先）", () => {
    const 环 = 造([员("A", "sales_mgr"), 员("B", "sales", { 实: "A" }), 员("C", "sales", { 实: "B", 虚: "A" })]);
    const r = Object.fromEntries(我带的人(谁("A"), 环).map((x) => [x.id, x.来源]));
    expect(r).toEqual({ B: "直属", C: "下级" });
  });
  it("成环不转圈", () => {
    const 环 = 造([员("X", "sales_mgr", { 实: "Y" }), 员("Y", "sales", { 实: "X" }), 员("Z", "sales", { 虚: "Y" })]);
    const r = Object.fromEntries(我带的人(谁("X"), 环).map((x) => [x.id, x.来源]));
    expect(r.X).toBeUndefined();
    expect(r.Y).toBe("直属");
    expect(r.Z).toBe("虚线");
  });
});
