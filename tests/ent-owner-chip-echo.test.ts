/**
 * 客户列表「负责人」筛选框回显（回显负责人，lib/enterprise/customer-scope.ts）：
 * - 销售（没有管理范围）地址栏带别人的 salesOwnerId：框里不回显那人（列表 0 条照旧，查询不动）；带自己的照旧
 * - 销售管理带下属 id：回显下属；系统管理员带谁都回显
 * 纯函数 + 真组织对象判管理范围，不碰库、不用时钟
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 建组织, type 组织 } from "@/lib/enterprise/org-core";
import { 看得到下属的, 能看全部, 有管理范围 } from "@/lib/enterprise/permissions";
import { 回显负责人 } from "@/lib/enterprise/customer-scope";

type 行 = { id: string; role?: string; bizRole: string; managerId?: string | null };
const 人们: 行[] = [
  { id: "dir", role: "ADMIN", bizRole: "director" },
  { id: "mgr", role: "MANAGER", bizRole: "sales_mgr" },
  { id: "s1", bizRole: "sales", managerId: "mgr" },
  { id: "s2", bizRole: "sales" },
];
const org: 组织 = 建组织(
  人们.map((m) => ({ id: m.id, role: m.role ?? "SALES", active: true })),
  人们.map((m) => ({ userId: m.id, deptId: null, bizRole: m.bizRole, line: null, managerId: m.managerId ?? null, dottedManagerId: null, noSettings: false })),
  [],
);
const 当 = (id: string) => ({ id, role: 人们.find((x) => x.id === id)?.role ?? "SALES" });
const 框 = (谁: string, raw: string | null | undefined) => 回显负责人(raw, 谁, (id) => 能看全部(当(谁), org) || 看得到下属的(org, 谁, id));

beforeEach(() => vi.stubEnv("CRM_ENTERPRISE", "1"));
afterEach(() => vi.unstubAllEnvs());

describe("负责人筛选框回显", () => {
  it("销售带别人的 id：框里为空", () => {
    expect(有管理范围(当("s2"), org)).toBe(false);
    expect(框("s2", "s1")).toBe("");
    expect(框("s2", "mgr")).toBe("");
  });
  it("销售带自己的 id、不带：照旧", () => {
    expect(框("s2", "s2")).toBe("s2");
    expect(框("s2", undefined)).toBe("");
    expect(框("s2", "")).toBe("");
  });
  it("销售管理带下属 id：回显下属", () => {
    expect(有管理范围(当("mgr"), org)).toBe(true);
    expect(框("mgr", "s1")).toBe("s1");
  });
  it("销售管理带非下属的 id：不回显", () => {
    expect(框("mgr", "s2")).toBe("");
    expect(框("mgr", "dir")).toBe("");
    expect(框("mgr", "mgr")).toBe("mgr");
  });
  it("系统管理员照旧：谁都回显", () => {
    expect(框("dir", "s1")).toBe("s1");
    expect(框("dir", "s2")).toBe("s2");
  });
  it("读不到组织（团队版）传有管理范围=true：不改原行为", () => {
    expect(回显负责人("x", "me", () => true)).toBe("x");
  });
});
