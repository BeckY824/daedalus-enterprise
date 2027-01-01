/**
 * 市场角色的项目页（11-04 V3.5.1 P-界面-05 / 08、P-看-05 / 06、P-线索-02），纯函数，规矩在 lib/enterprise/market-view.ts：
 *   - 视角：只认市场成员（含渠运）/ 市场管理；兼着总管理 / 销售 / 销管的、设了「只看某人」的不算（照旧）
 *   - 圈：市场成员 = 自己；市场管理 = 自己 + 全部下级（实线逐级业务线对得上 + 经虚线不按线滤，E-1226 第二步）
 *   - 项目条件：不在公海；负责的 ∪ 创建的且已分出去 ∪ 我是已加入组员；创建人筛选只认圈里的人
 *   - 只看进度：负责人不在圈里、我不是组员、不是等我拍板的市场复核
 *   - 挡详情：不是市场视角不管；进了公海的不挡（公海那条照旧）
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { 组织, 组织成员 } from "@/lib/project-core/org-core";
import { 市场项目条件, 部门市场无市场角色, 部门市场无市场角色该转向 } from "@/lib/enterprise/market-view"; import { 市场视角of, 市场圈, 只看进度, 市场挡详情 } from "@/lib/biz-core/market-view-core";

const 人 = (userId: string, 角色们: string[], o: Partial<组织成员> = {}): [string, 组织成员] => [
  userId,
  { userId, deptId: null, bizRole: (角色们[0] ?? null) as 组织成员["bizRole"], 角色们: 角色们 as 组织成员["角色们"], line: null, managerId: null, dottedManagerId: null, 不管设置: false, ...o },
];
// 市管 m 下面：市场成员 a（实线）→ a 下面 a2（逐级）；b 是虚线下属（E-1226 第二步起也在圈里）；s 是销售
const org: 组织 = {
  成员: new Map([
    人("m", ["marketing_mgr"]),
    人("a", [], { managerId: "m" }),
    人("a2", [], { managerId: "a" }),
    人("b", [], { dottedManagerId: "m" }),
    人("ops", ["channel_ops"]),
    人("s", ["sales"], { managerId: "m" }),
    人("mix", ["marketing_mgr", "sales_mgr"]),
    人("d", ["director"]),
    人("w", ["marketing_mgr"]),
    人("c", ["coach"]),
    人("adm", ["admin"]),
  ]),
  部门: new Map(),
  只看某人: new Map([["w", "a"]]),
};
const 市场成员集 = new Set(["a", "a2", "b", "c", "adm"]);

let 原 = process.env.CRM_ENTERPRISE;
beforeAll(() => { 原 = process.env.CRM_ENTERPRISE; process.env.CRM_ENTERPRISE = "1"; });
afterAll(() => { if (原 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原; });

describe("市场视角", () => {
  it("市场成员（名单里的、渠运）/ 市场管理；兼销售、销管、总管理的不算；设了只看某人的不算；没 org = null", () => {
    expect(市场视角of(org, "a", 市场成员集)).toBe("市场成员");
    expect(市场视角of(org, "ops", 市场成员集)).toBe("市场成员");
    expect(市场视角of(org, "m", 市场成员集)).toBe("市场管理");
    expect(市场视角of(org, "s", 市场成员集)).toBeNull();
    expect(市场视角of(org, "mix", 市场成员集)).toBeNull();
    expect(市场视角of(org, "d", 市场成员集)).toBeNull();
    expect(市场视角of(org, "w", 市场成员集)).toBeNull();
    expect(市场视角of(null, "a", 市场成员集)).toBeNull();
    expect(市场视角of(org, "nobody", 市场成员集)).toBeNull();
    // 销售教练、只读管理员放在市场部门里也不算（看全部那一类，11-22 录音点评跟进）
    expect(市场视角of(org, "c", 市场成员集)).toBeNull();
    expect(市场视角of(org, "adm", 市场成员集)).toBeNull();
  });

  it("部门认的市场成员、没有市场角色（P-看-17 / X-165）：名单里、没市场角色、市场视角不认（不论兼什么业务角色）；该转向只认自己建的、分给别人、没进组、不在公海", () => {
    const o: 组织 = {
      ...org,
      成员: new Map([...org.成员, 人("ms", ["sales"]), 人("mo", ["channel_ops", "sales"]), 人("mm", ["sales", "sales_mgr"]), 人("mp", ["sales_mgr", "project_ops"]), 人("po", ["project_ops"]), 人("mk", ["marketing_mgr", "sales"])]),
    };
    const 集 = new Set([...市场成员集, "ms", "mo", "mm", "mp", "po", "mk", "s", "w"]);
    // 兼销管（mm、mp）都算；教练（c，看全部）不算；有市场角色（mo、mk）、市场视角认的（a、纯项目组员 po）、只看某人（w）不算
    expect(["ms", "mo", "mm", "mp", "po", "mk", "a", "c", "s", "w"].map((x) => 部门市场无市场角色(o, x, 集))).toEqual([true, false, true, true, false, false, false, false, true, false]);
    // 教练（c）、系统管理员、只读管理员详情本来进得去，不算这一类（手动带 hl 不落到市场那套项目页，总控 11-25 收紧）
    expect(部门市场无市场角色(o, "s", 市场成员集)).toBe(false);
    expect(部门市场无市场角色(null, "ms", 集)).toBe(false);
    expect([
      部门市场无市场角色该转向(o, "ms", 集, { ownerId: "x", creatorId: "ms" }),
      部门市场无市场角色该转向(o, "ms", 集, { ownerId: "ms", creatorId: "ms" }),
      部门市场无市场角色该转向(o, "ms", 集, { ownerId: "x", creatorId: "y" }),
      部门市场无市场角色该转向(o, "ms", 集, { ownerId: "x", creatorId: "ms", 已加入: ["ms"] }),
      部门市场无市场角色该转向(o, "ms", 集, { ownerId: "x", creatorId: "ms", pooledAt: new Date() }),
      部门市场无市场角色该转向(o, "ms", 集, { ownerId: "", creatorId: "ms" }),
    ]).toEqual([true, false, false, false, false, false]);
  });

  it("圈：市场成员只有自己；市场管理 = 自己 + 全部下级（实线逐级 + 虚线下属，虚线算）", () => {
    expect(市场圈(org, "a", "市场成员")).toEqual(["a"]);
    expect(new Set(市场圈(org, "m", "市场管理"))).toEqual(new Set(["m", "a", "a2", "b", "s"]));
  });

  it("业务线：实线下属业务线对不上的不进圈", () => {
    const 分线: 组织 = {
      成员: new Map([人("m", ["marketing_mgr"], { line: "国内" as never }), 人("x", [], { managerId: "m", line: "海外" as never }), 人("y", [], { managerId: "m" })]),
      部门: new Map(),
    };
    expect(new Set(市场圈(分线, "m", "市场管理"))).toEqual(new Set(["m", "y"]));
  });
});

describe("项目条件", () => {
  it("不在公海；负责的 ∪ 创建的且有负责人 ∪ 已加入组员", () => {
    expect(市场项目条件("a", ["a"])).toEqual({
      pooledAt: null,
      OR: [
        { ownerId: { in: ["a"] } },
        { creatorId: { in: ["a"] }, ownerId: { not: "" } },
        { members: { some: { userId: "a", inviteStatus: "JOINED" } } },
      ],
    });
  });

  it("创建人筛选只认圈里的人，圈外的当没筛", () => {
    expect(市场项目条件("m", ["m", "a"], "a")).toMatchObject({ creatorId: "a" });
    expect(市场项目条件("m", ["m", "a"], "zz")).not.toHaveProperty("creatorId");
    expect(市场项目条件("m", ["m", "a"], "")).not.toHaveProperty("creatorId");
  });
});

describe("只看进度 / 挡详情", () => {
  it("只看进度：负责人在圈里、我是组员、等我复核 → 能进；别的 → 只看进度", () => {
    expect(只看进度(["a"], "a", { ownerId: "a" })).toBe(false);
    expect(只看进度(["a"], "a", { ownerId: "s" })).toBe(true);
    expect(只看进度(["a"], "a", { ownerId: "s", 已加入: ["a"] })).toBe(false);
    expect(只看进度(["a"], "a", { ownerId: "s" }, true)).toBe(false);
  });

  it("挡详情：市场成员分出去的挡；市场管理看下属负责的不挡、圈外的挡；进了公海的不挡；不是市场视角不管", () => {
    expect(市场挡详情(org, "a", 市场成员集, { ownerId: "s", pooledAt: null })).toBe(true);
    expect(市场挡详情(org, "a", 市场成员集, { ownerId: "a", pooledAt: null })).toBe(false);
    expect(市场挡详情(org, "a", 市场成员集, { ownerId: "s", pooledAt: new Date() })).toBe(false);
    expect(市场挡详情(org, "m", 市场成员集, { ownerId: "a2", pooledAt: null })).toBe(false);
    expect(市场挡详情(org, "m", 市场成员集, { ownerId: "b", pooledAt: null })).toBe(false); // 虚线下属在圈里（E-1226 第二步）
    expect(市场挡详情(org, "m", 市场成员集, { ownerId: "ops", pooledAt: null })).toBe(true);
    expect(市场挡详情(org, "m", 市场成员集, { ownerId: "ops", pooledAt: null }, true)).toBe(false);
    expect(市场挡详情(org, "s", 市场成员集, { ownerId: "d", pooledAt: null })).toBe(false);
    expect(市场挡详情(null, "a", 市场成员集, { ownerId: "s", pooledAt: null })).toBe(false);
  });
});
