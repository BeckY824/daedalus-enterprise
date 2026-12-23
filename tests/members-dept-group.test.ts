import { 读全局样式 } from "./css-read";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { 按部门分组, 未分部门 } from "@/lib/enterprise/settings-page";

const tsx = readFileSync("src/app/(app)/settings/MembersTab.tsx", "utf8");
const view = readFileSync("src/app/(app)/settings/SettingsView.tsx", "utf8");
const css = 读全局样式();

const 部门 = [
  { id: "a", name: "内贸", parentId: null, sort: 0 },
  { id: "b", name: "外贸", parentId: null, sort: 1 },
  { id: "a1", name: "销售部", parentId: "a", sort: 0 },
  { id: "b1", name: "销售部", parentId: "b", sort: 0 },
  { id: "c", name: "空部门", parentId: null, sort: 2 },
];

describe("团队成员按部门分组", () => {
  const 成员 = [
    { id: "1", deptId: null }, { id: "2", deptId: "b1" }, { id: "3", deptId: "a1" },
    { id: "4", deptId: "gone" }, { id: "5", deptId: "b1" }, { id: "6", deptId: "b" },
  ];
  const 组 = 按部门分组(成员, 部门);
  it("组序跟部门树，未分部门在末，空部门不出组，人数对", () => {
    expect(组.map((g) => g.键)).toEqual(["a1", "b", "b1", "__无"]);
    expect(组.map((g) => g.成员.length)).toEqual([1, 1, 2, 2]);
    expect(组[组.length - 1].标题).toBe(未分部门);
  });
  it("同名部门带上级路径区分", () => {
    const 标题 = 组.map((g) => g.标题);
    expect(new Set(标题).size).toBe(标题.length);
    expect(标题.filter((t) => t.includes("销售部")).every((t) => t !== "销售部")).toBe(true);
  });
  it("MembersTab 接上分组：组头「标题 · 人数」、每组一张 member-table、SettingsView 传部门", () => {
    expect(tsx).toMatch(/按部门分组\(/);
    expect(tsx).toMatch(/className="org-dept-h">\{g\.标题\}<span>\{g\.行们\.length\} 人/);
    expect(tsx).toMatch(/className="member-table"/);
    expect(view).toMatch(/部门=\{组织架构\?\.部门\}/);
  });
});

describe("左栏点击后不留焦点底色", () => {
  it("鼠标点过的 :focus 清底色，键盘走到的显示归 24-focus.css（T-0901：浅灰底、不画框）", () => {
    expect(css).toMatch(/\.set-nav-i:focus:not\(:focus-visible\):not\(:hover\):not\(\.on\) \{ background: none/);
    expect(css).not.toMatch(/\.set-nav-i:focus-visible/);
  });
});
