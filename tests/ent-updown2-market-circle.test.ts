/**
 * 上下级第二步（E-1226）：市场管理那一圈并入「逐级、含虚线」。只放「看」，写 / 转让 / 审批不变。
 * 一处判定：permissions.ts 看得到的全部下级 / 市场管理看的下级（底下是 org-core 全部下级，不另造算法）。
 * 纯函数用例，不碰库；不依赖今天的日期。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { 组织, 组织成员 } from "@/lib/project-core/org-core";
import { 全部下级 } from "@/lib/project-core/org-core";
import { 市场圈 } from "@/lib/enterprise/market-view";
import { 市场的人 } from "@/lib/enterprise/visibility";
import { 看得到下属的, 看得到的全部下级, 市场管理看的下级, 能看项目, 能转让项目 } from "@/lib/enterprise/permissions";

const 人 = (userId: string, 角色们: string[], o: Partial<组织成员> = {}): [string, 组织成员] => [
  userId,
  { userId, deptId: null, bizRole: (角色们[0] ?? null) as 组织成员["bizRole"], 角色们: 角色们 as 组织成员["角色们"], line: null, managerId: null, dottedManagerId: null, 不管设置: false, ...o },
];
// m(市场管理) → a(实线) → a2(实线)；m 虚线管 v；v 的实线下属 v2；a 虚线管 x（混合链：实线下属的虚线下属）；x 的实线下属 x2
const org: 组织 = {
  成员: new Map([
    人("m", ["marketing_mgr"]),
    人("a", ["channel_ops"], { managerId: "m" }),
    人("a2", ["channel_ops"], { managerId: "a" }),
    人("v", ["channel_ops"], { dottedManagerId: "m" }),
    人("v2", ["channel_ops"], { managerId: "v" }),
    人("x", ["channel_ops"], { dottedManagerId: "a" }),
    人("x2", ["channel_ops"], { managerId: "x" }),
    人("out", []),
  ]),
  部门: new Map(),
};
const 市场成员集 = new Set(["a", "a2", "v", "v2", "x", "x2", "out"]);

// 企业版开关：权限判定里 老() 不开会走旧路径（桌面端）
beforeEach(() => vi.stubEnv("CRM_ENTERPRISE", "1"));
afterEach(() => vi.unstubAllEnvs());

describe("市场管理那一圈 = 全部下级（逐级含虚线）", () => {
  it("圈：本人 + 实线逐级 + 虚线下属及其实线下属 + 混合链；圈外的人不进", () => {
    expect(new Set(市场圈(org, "m", "市场管理"))).toEqual(new Set(["m", "a", "a2", "v", "v2", "x", "x2"]));
    expect(市场圈(org, "m", "市场成员")).toEqual(["m"]);
  });

  it("一处判定：圈 / 看得到的全部下级 / 看得到下属的 三者同一批人（不另算第二份）", () => {
    const 名单 = 看得到的全部下级(org, "m");
    expect(名单).toEqual(new Set([...全部下级(org, "m").实线, ...全部下级(org, "m").经虚线]));
    for (const id of org.成员.keys()) expect(看得到下属的(org, "m", id)).toBe(名单.has(id));
  });

  it("虚线下属不按业务线滤；实线下属照按线滤", () => {
    const 分线: 组织 = {
      成员: new Map([
        人("m", ["marketing_mgr"], { line: "国内" as never }),
        人("r", [], { managerId: "m", line: "海外" as never }),
        人("d", [], { dottedManagerId: "m", line: "海外" as never }),
      ]),
      部门: new Map(),
    };
    expect(new Set(市场圈(分线, "m", "市场管理"))).toEqual(new Set(["m", "d"]));
  });

  it("市场管理看的下级 = 看得到的全部下级 ∪ 直属一级（直属下级跨线也不收窄，11-05 口径）", () => {
    const 分线: 组织 = {
      成员: new Map([
        人("m", ["marketing_mgr"], { line: "国内" as never }),
        人("r", [], { managerId: "m", line: "海外" as never }),
        人("r2", [], { managerId: "r", line: "海外" as never }),
        人("d", [], { dottedManagerId: "m", line: "海外" as never }),
      ]),
      部门: new Map(),
    };
    expect(市场管理看的下级(分线, "m")).toEqual(new Set(["r", "d"]));
    expect(看得到的全部下级(分线, "m")).toEqual(new Set(["d"]));
  });

  it("按市场成员相关放开读（市场的人）：市场管理 = 本人 + 下级里的市场成员，含虚线和混合链；不是市场管理只有自己", () => {
    const 部门设置 = undefined;
    const 人名单 = JSON.stringify([...市场成员集]);
    expect(new Set(市场的人(org, "m", true, 部门设置, 人名单))).toEqual(new Set(["m", "a", "a2", "v", "v2", "x", "x2"]));
  });

  it("项目详情：市场管理看得到虚线下属 / 混合链上的人建的项目；圈外的人建的看不到", () => {
    const 项 = (creatorId: string) => ({ ownerId: "someone", creatorId, pooledAt: null, 已加入: [] as string[] }) as never;
    const me = { id: "m", role: "USER" } as never;
    for (const c of ["a", "a2", "v", "v2", "x", "x2"]) expect(能看项目(me, 项(c), org), `创建人 ${c}`).toBe(true);
    expect(能看项目(me, 项("out"), org)).toBe(false);
  });

  it("写不放大：虚线下属 / 混合链名下的项目，市场管理不能转让", () => {
    const me = { id: "m", role: "USER" } as never;
    for (const o of ["v", "v2", "x", "x2"]) expect(能转让项目(me, { ownerId: o, creatorId: o, pooledAt: null } as never, org)).toBe(false);
  });
});
