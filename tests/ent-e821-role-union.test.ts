/**
 * E-821 多角色取并集（阶段 1）：教练兼别的角色。纯函数用例（组织在内存里造，不碰库）。
 * 教练给看全部；写 / 提成 / 当负责人按别的角色；电话和提成对「不参与的项目」仍藏；纯教练、纯组员行为不变。
 */
import { describe, it, expect } from "vitest";
import { 建组织 } from "@/lib/enterprise/org-core";
import {
  只读角色, 是教练, 是兼教练, 教练看全部, 能看全部, 能看项目, 能编辑项目, 能当负责人, 能领公海, 能新建和领取, 只读话of,
} from "@/lib/enterprise/permissions";
import { 角色组合问题, 是只读角色们 } from "@/lib/sync/dept-policy";
import { 按教练字段 } from "@/lib/enterprise/field-perm-table";
import { 组织范围of } from "@/lib/enterprise/visibility";
import { 能看提成 } from "@/packs/finance/lib/commission-db";
import { 发起身份of } from "@/packs/coach/lib/coach-topic";
import { 去教练 } from "@/lib/enterprise/coach-union-phone";
import { 要打码, 给人看的文件名, 给人看的文字 } from "@/lib/enterprise/recording/rec";

process.env.CRM_ENTERPRISE = "1";
const 成 = (userId: string, bizRole: string, managerId: string | null = null) => ({ userId, deptId: null, bizRole, line: null, managerId, dottedManagerId: null });
const 号 = (id: string) => ({ id, role: "SALES", active: true });
const 组织 = 建组织(
  ["u_cp", "u_c", "u_p", "u_o", "u_s"].map(号),
  [成("u_cp", "coach,project_ops"), 成("u_c", "coach"), 成("u_p", "project_ops"), 成("u_o", "sales"), 成("u_s", "coach,sales")],
  [],
);
const 项目参与 = { ownerId: "u_o", 已加入: ["u_cp", "u_p"] };
const 项目别的 = { ownerId: "u_o", 已加入: [] as string[] };
const 谁们 = (id: string) => ({ id, role: "SALES" });
const cp = 谁们("u_cp"), c = 谁们("u_c"), p = 谁们("u_p"), s = 谁们("u_s");

describe("存角色（P-教练-09 废）", () => {
  it("教练可兼任何角色；管理员一票否决照旧", () => {
    expect(角色组合问题(["coach", "project_ops"])).toBeNull();
    expect(角色组合问题(["coach", "sales_mgr", "sales"])).toBeNull();
    expect(角色组合问题(["admin", "channel_ops"])).not.toBeNull();
  });
});

describe("只读收窄到纯教练", () => {
  it("纯教练只读；兼教练不只读；兼总管理不只读；管理员照旧", () => {
    expect(是只读角色们(["coach"])).toBe(true);
    expect(是只读角色们(["coach", "project_ops"])).toBe(false);
    expect(是只读角色们(["coach", "director"])).toBe(false);
    expect(是只读角色们(["admin"])).toBe(true);
    expect(只读角色(c, 组织)).toBe(true);
    expect(只读角色(cp, 组织)).toBe(false);
    expect(是教练(c, 组织)).toBe(true);
    expect(是教练(cp, 组织)).toBe(false);
    expect(是兼教练(cp, 组织)).toBe(true);
    expect(是兼教练(c, 组织)).toBe(false);
    expect(只读话of(c, 组织)).toMatch(/销售教练/);
  });
  it("教练的电话固定藏只对纯教练", () => {
    expect(按教练字段(["coach"])).toBe(true);
    expect(按教练字段(["coach", "project_ops"])).toBe(false);
    expect(按教练字段(["coach", "director"])).toBe(false);
  });
});

describe("看：教练给的看全部，兼教练也有", () => {
  it("能看别人的、没参与的项目；纯组员看不到；能看全部（提成那类）不放", () => {
    expect(教练看全部(cp, 组织)).toBe(true);
    expect(能看项目(cp, 项目别的, 组织)).toBe(true);
    expect(能看项目(c, 项目别的, 组织)).toBe(true);
    expect(能看项目(p, 项目别的, 组织)).toBe(false);
    expect(能看项目(p, 项目参与, 组织)).toBe(true);
    expect(能看全部(cp, 组织)).toBe(false);
  });
  it("列表范围：兼教练读到所有成员、写只有自己；纯教练不限定", () => {
    const r = 组织范围of(组织, null, "u_cp");
    expect(r?.写).toEqual(["u_cp"]);
    expect(new Set(r?.读)).toEqual(new Set(["u_cp", "u_c", "u_p", "u_o", "u_s"]));
    expect(组织范围of(组织, null, "u_c")).toBeNull();
    expect(组织范围of(组织, null, "u_p")?.读).toBeUndefined();
  });
});

describe("写 / 提成：按别的角色，参与的项目才给", () => {
  it("兼教练+销售：能当负责人、能领公海、能新建；纯教练不能", () => {
    expect(能当负责人(组织, "u_s")).toBe(true);
    expect(能当负责人(组织, "u_c")).toBe(false);
    expect(能领公海(s, 组织)).toBe(true);
    expect(能新建和领取(s, 组织)).toBe(true);
  });
  it("销售兼教练：自己负责的项目能编辑，别人的只读", () => {
    expect(能编辑项目(s, { ownerId: "u_s" }, 组织)).toBe(true);
    expect(能编辑项目(s, { ownerId: "u_o" }, 组织)).toBe(false);
    expect(能编辑项目(c, { ownerId: "u_c" }, 组织)).toBe(false);
  });
  it("提成：参与项目（在组名单）可见，非参与藏；纯教练都藏；纯组员不变", () => {
    expect(能看提成(cp, { ownerId: "u_o" }, new Set(["u_cp"]), 组织)).toBe(true);
    expect(能看提成(cp, { ownerId: "u_o" }, new Set(), 组织)).toBe(false);
    expect(能看提成(c, { ownerId: "u_o" }, new Set(["u_c"]), 组织)).toBe(false);
    expect(能看提成(p, { ownerId: "u_o" }, new Set(["u_p"]), 组织)).toBe(true);
    expect(能看提成(p, { ownerId: "u_o" }, new Set(), 组织)).toBe(false);
  });
});

describe("教练主题、去教练", () => {
  it("兼教练也按销售教练身份发起（自己负责的不发）；纯组员不能", () => {
    const 题 = { ownerId: "u_o", pooledAt: null, deletedAt: null, result: null, 已加入: [] as string[] } as never;
    expect(发起身份of(cp, 题, 组织)).toBe("销售教练");
    expect(发起身份of(c, 题, 组织)).toBe("销售教练");
    expect(发起身份of(p, 题, 组织)).toBeNull();
  });
  it("去教练：只摘这个人的 coach", () => {
    const o = 去教练(组织, "u_cp");
    expect(o.成员.get("u_cp")?.角色们).toEqual(["project_ops"]);
    expect(组织.成员.get("u_cp")?.角色们).toContain("coach");
  });
});

describe("录音点评打码：兼教练按项目判（审后改 2）", () => {
  it("要打码：纯教练一律；兼教练 参与（组员）不打、负责人不打、不参与 / 没带项目打；销售不打", () => {
    expect(要打码(c, 组织, 项目参与)).toBe(true);
    expect(要打码(cp, 组织, 项目参与)).toBe(false);
    expect(要打码(cp, 组织, 项目别的)).toBe(true);
    expect(要打码(cp, 组织, { ownerId: "u_cp" })).toBe(false);
    expect(要打码(cp, 组织, null)).toBe(true);
    expect(要打码(p, 组织, 项目别的)).toBe(false);
    expect(要打码(cp, null, 项目别的)).toBe(false);
  });
  it("给人看的文件名 / 文字：兼教练参与项目原样、不参与打码；纯教练都打", () => {
    const 名 = "通话录音 13812345678.m4a";
    expect(给人看的文件名(名, cp, 组织, 项目参与)).toBe(名);
    expect(给人看的文件名(名, cp, 组织, 项目别的)).toContain("****");
    expect(给人看的文件名(名, c, 组织, 项目参与)).toContain("****");
    const 字 = "客户电话 13812345678 约明天";
    expect(给人看的文字(字, cp, 组织, 项目参与)).toBe(字);
    expect(给人看的文字(字, cp, 组织, 项目别的)).not.toContain("13812345678");
    expect(给人看的文字(字, c, 组织, 项目参与)).not.toContain("13812345678");
  });
});
