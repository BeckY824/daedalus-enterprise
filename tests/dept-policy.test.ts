/**
 * 团队版项目模式 1b（2026-10-23）：部门、角色、范围的纯函数。中继那一半在 sync-scoped-dept.test.ts
 */
import { expect, it } from "vitest";
import { 一级部门表, 默认一级部门, 推业务角色, 老角色, 默认范围, 虚线下属 } from "@/lib/role-policy";

const t = (n: number) => new Date(2026, 9, 23, 0, n);
const depts = [
  { id: "nei", parentId: null, createdAt: t(1) },
  { id: "nei-1", parentId: "nei", createdAt: t(2) },
  { id: "nei-1-a", parentId: "nei-1", createdAt: t(3) },
  { id: "wai", parentId: null, createdAt: t(4) },
  { id: "loop-1", parentId: "loop-2", createdAt: t(5) },
  { id: "loop-2", parentId: "loop-1", createdAt: t(6) },
  { id: "dangling", parentId: "gone", createdAt: t(7) },
];

it("一级部门表：顺着上级走到顶；成环、断链的不算在任何部门", () => {
  const m = 一级部门表(depts);
  expect(Object.fromEntries(m)).toEqual({ nei: "nei", "nei-1": "nei", "nei-1-a": "nei", wai: "wai" });
});

it("默认一级部门：建得最早的；没有一级部门是 null", () => {
  expect(默认一级部门(depts)).toBe("nei");
  expect(默认一级部门([{ id: "b", parentId: null, createdAt: t(1) }, { id: "a", parentId: null, createdAt: t(1) }])).toBe("a");
  expect(默认一级部门([])).toBeNull();
});

it("老角色互推：默认值等于现在的行为", () => {
  expect(推业务角色(true, "member")).toBe("director");
  expect(推业务角色(false, "manager")).toBe("sales_mgr");
  expect(推业务角色(false, "member")).toBe("sales");
  expect(推业务角色(false, null)).toBe("sales");
  expect([老角色("director"), 老角色("admin"), 老角色("sales_mgr"), 老角色("sales"), 老角色("project_ops")]).toEqual(["manager", "manager", "manager", "member", "member"]);
  expect(默认范围).toMatchObject({ director: "all", admin: "all", sales_mgr: "dept", sales: "self_share" });
});

it("虚线下属：整条链往下、层数可限、成环不转圈、走了的人断链", () => {
  // a ← b ← c ← d（b 的虚线上级是 a……）；e 和 f 互为虚线上级
  const 上级 = new Map<string, string | null>([["b", "a"], ["c", "b"], ["d", "c"], ["e", "f"], ["f", "e"], ["a", null]]);
  const 在册 = new Set(["a", "b", "c", "d", "e", "f"]);
  expect([...虚线下属(上级, "a", 在册)].sort()).toEqual(["acct_b", "acct_c", "acct_d"]);
  expect([...虚线下属(上级, "a", 在册, 1)]).toEqual(["acct_b"]);
  expect([...虚线下属(上级, "a", 在册, 2)].sort()).toEqual(["acct_b", "acct_c"]);
  expect([...虚线下属(上级, "e", 在册)]).toEqual(["acct_f"]);
  expect([...虚线下属(上级, "d", 在册)]).toEqual([]);
  // c 走了：a 只剩 b，d 也断开
  expect([...虚线下属(上级, "a", new Set(["a", "b", "d"]))]).toEqual(["acct_b"]);
});
