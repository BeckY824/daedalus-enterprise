/**
 * 教练「带哪些人」只认有销售角色的人（T-0450，E-1360）：展开名单部门时只展开有 sales / sales_mgr 的人，角色变了当场跟着变。
 * 纯函数，组织在内存里造，人名全是编造。服务端拒绝和设置页选项见同名系列用例（db / options.ui）。
 */
import { describe, it, expect } from "vitest";
process.env.CRM_ENTERPRISE = "1";
import { 建组织 } from "@/lib/project-core/org-core";
import { 填教练范围, 教练范围人们, 有销售角色 } from "@/lib/enterprise/coach-scope";

const 成 = (userId: string, bizRole: string, deptId: string | null) => ({ userId, deptId, bizRole, line: null, managerId: null, dottedManagerId: null });
const 号 = (id: string, active = true) => ({ id, role: "SALES", active });
const 部 = (id: string, name: string, parentId: string | null) => ({ id, name, parentId, sort: 0 });
const 造 = (角色: Record<string, string>, 名单: Record<string, string[]>) => 填教练范围(
  建组织(["c", "a", "m", "k", "o", "t"].map((i) => 号(i)).concat([号("gone", false)]),
    [成("c", "coach", "d1"), 成("a", 角色.a ?? "sales", "d1"), 成("m", 角色.m ?? "sales_mgr", "d2"), 成("k", 角色.k ?? "marketing", "d1"), 成("o", 角色.o ?? "ops", "d2"), 成("t", 角色.t ?? "sales,coach", "d1"), 成("gone", "sales", "d1")],
    [部("d1", "甲部", null), 部("d2", "甲部下组", "d1")]),
  true, JSON.stringify(名单));

describe("展开名单部门只带有销售角色的人", () => {
  it("部门项只展开 sales / sales_mgr 的在职人；市场、运营、停用的不进；教练自己不进", () => {
    expect([...教练范围人们(造({}, { c: ["dept:d1"] }), "c")!].sort()).toEqual(["a", "m", "t"]);
  });
  it("角色变了当场跟着变：销售改成别的角色就出去，别的角色加上销售就进来", () => {
    expect([...教练范围人们(造({ a: "marketing" }, { c: ["dept:d1"] }), "c")!].sort()).toEqual(["m", "t"]);
    expect([...教练范围人们(造({ k: "marketing,sales" }, { c: ["dept:d1"] }), "c")!].sort()).toEqual(["a", "k", "m", "t"]);
  });
  it("单独点名的人照认（含没有销售角色的，老数据 / 已在名单里的可留）", () => {
    expect([...教练范围人们(造({}, { c: ["dept:d1", "k"] }), "c")!].sort()).toEqual(["a", "k", "m", "t"]);
  });
  it("有销售角色 = sales 或 sales_mgr 任一", () => {
    const org = 造({}, {});
    expect(["a", "m", "t"].map((i) => 有销售角色(org, i))).toEqual([true, true, true]);
    expect(["k", "o", "c", "不存在"].map((i) => 有销售角色(org, i))).toEqual([false, false, false, false]);
  });
});
