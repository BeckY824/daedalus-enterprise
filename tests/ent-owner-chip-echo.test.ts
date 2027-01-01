/**
 * 客户列表「负责人」筛选框回显（回显负责人，lib/enterprise/customer-scope.ts）：
 * - 销售（没有管理范围）地址栏带别人的 salesOwnerId：框里不回显那人（列表 0 条照旧，查询不动）；带自己的照旧
 * - 销售管理带下属 id：回显下属；系统管理员带谁都回显
 * 回显可见（visibility.ts）和列表查询（算原）同一口径：列表看得到他名下的就回显，看不到的不回显；每种角色一条
 * 纯函数 + 真组织对象判管理范围，不碰库、不用时钟
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 填组织设置, 建组织, type 组织 } from "@/lib/project-core/org-core";
import { 回显可见 } from "@/lib/enterprise/visibility";
import { 有管理范围 } from "@/lib/enterprise/permissions";
import { 回显负责人 } from "@/lib/enterprise/customer-scope";

type 行 = { id: string; role?: string; bizRole: string; managerId?: string | null; line?: string | null; dotted?: string | null; active?: boolean };
const 人们: 行[] = [
  { id: "dir", role: "ADMIN", bizRole: "director" },
  { id: "mgr", role: "MANAGER", bizRole: "sales_mgr" },
  { id: "s1", bizRole: "sales", managerId: "mgr" },
  { id: "s2", bizRole: "sales" },
  // 条线总管理（外贸）：本线同事 w1，别线 n1
  { id: "ldir", bizRole: "director", line: "外贸" },
  { id: "w1", bizRole: "sales", line: "外贸" },
  { id: "n1", bizRole: "sales", line: "内贸" },
  // 按线管理员（内贸）
  { id: "ladm", bizRole: "admin", line: "内贸" },
  // 兼教练（销售 + 教练）
  { id: "coach", bizRole: "sales,coach" },
  // 市场管理：市场下属 mk1（市场成员）
  { id: "mkm", bizRole: "marketing_mgr" },
  { id: "mk1", bizRole: "channel_ops", managerId: "mkm" },
  // 只看某人：盯 s1
  { id: "watch", bizRole: "marketing_mgr" },
  // 销售管理带停用下属（离职上级 = mgr）
  { id: "gone", bizRole: "sales", managerId: "mgr", active: false },
  // 没设业务角色
  { id: "nobody", bizRole: "" },
];
const org: 组织 = 填组织设置(
  建组织(
    人们.map((m) => ({ id: m.id, role: m.role ?? "SALES", active: m.active !== false })),
    人们.map((m) => ({ userId: m.id, deptId: null, bizRole: m.bizRole, line: m.line ?? null, managerId: m.managerId ?? null, dottedManagerId: m.dotted ?? null, noSettings: false })),
    [],
  ),
  null,
  JSON.stringify({ watch: "s1" }),
);
const 当 = (id: string) => ({ id, role: 人们.find((x) => x.id === id)?.role ?? "SALES" });
const 框 = (谁: string, raw: string | null | undefined, 规则开 = true) => 回显负责人(raw, 谁, (id) => 回显可见(org, 谁, id, 规则开));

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
  it("规则「按组织看客户」关着：销售不限定，别人的 id 也回显（列表同样看得到）", () => {
    expect(框("s2", "s1", false)).toBe("s1");
    expect(框("s2", "mgr", false)).toBe("mgr");
  });
  it("销售带非可见的人：规则开着不回显", () => {
    expect(框("s2", "w1", true)).toBe("");
  });
  it("没设业务角色：规则关着也只看公海，不回显别人", () => {
    expect(框("nobody", "s1", false)).toBe("");
    expect(框("nobody", "s1", true)).toBe("");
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
  it("销售管理：停用下属（离职上级是他）名下的也回显", () => {
    expect(框("mgr", "gone")).toBe("gone");
    expect(框("s2", "gone")).toBe("");
  });
  it("系统管理员照旧：谁都回显", () => {
    expect(框("dir", "s1")).toBe("s1");
    expect(框("dir", "s2")).toBe("s2");
    expect(框("dir", "gone")).toBe("gone");
  });
  it("条线总管理：本线同事回显，别线的人不回显", () => {
    expect(框("ldir", "w1")).toBe("w1");
    expect(框("ldir", "n1")).toBe("");
    expect(框("ldir", "s2")).toBe("");
  });
  it("按线管理员（读 = 线上的人）：线上回显，线外不回显", () => {
    expect(框("ladm", "n1")).toBe("n1");
    expect(框("ladm", "w1")).toBe("");
    expect(框("ladm", "s2")).toBe("");
  });
  it("兼教练（看全部）：谁都回显，含停用的", () => {
    expect(框("coach", "s1")).toBe("s1");
    expect(框("coach", "dir")).toBe("dir");
    expect(框("coach", "gone")).toBe("gone");
  });
  it("只看某人：只回显那个人和自己，规则开不开都一样", () => {
    expect(框("watch", "s1")).toBe("s1");
    expect(框("watch", "s1", false)).toBe("s1");
    expect(框("watch", "s2")).toBe("");
    expect(框("watch", "s2", false)).toBe("");
    expect(框("watch", "watch")).toBe("watch");
  });
  it("市场管理：市场下属回显，别的销售不回显", () => {
    expect(框("mkm", "mk1")).toBe("mk1");
    expect(框("mkm", "s2")).toBe("");
  });
  it("读不到组织（团队版）传 () => true：不改原行为", () => {
    expect(回显负责人("x", "me", () => true)).toBe("x");
  });
});
