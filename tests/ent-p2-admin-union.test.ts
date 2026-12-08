/**
 * P2 乙 3.1b 阶段一：只读管理员可兼销售、销售管理（P-角色-02，E-789 三）；不兼总管理。纯函数用例（组织在内存里造，不碰库）。
 * 每条口径四种身份各一条：只读管理员单身份 / 兼销售 / 兼销售管理 / 试图兼总管理。
 *   P-角色-02 存角色、看全部；P-判定-02 编辑；P-转-01 转让；P-转-08 接手人；P-公海-01 领公海。后台设置、导入导出仍只给总管理。
 */
import { describe, it, expect } from "vitest";
import { 建组织, 管理员类别of } from "@/lib/enterprise/org-core";
import {
  只读角色, 是兼管理员, 管理员看全部, 兼看全部, 能看全部, 能看项目, 能编辑项目, 能转让项目, 能转让客户, 能改客户, 能当负责人, 不能当负责人话,
  公海分不给话, 能领公海, 能新建和领取, 能进设置, 能改后台设置, 是系统管理员,
} from "@/lib/enterprise/permissions";
import { 角色组合问题, 是只读角色们, 是兼管理员们, 是兼教练们 } from "@/lib/sync/dept-policy";
import { 按教练字段 } from "@/lib/enterprise/field-perm-table";
import { 能用分配方式, 分配方式id } from "@/lib/enterprise/assign-use";
import { 管理员同事只读话 } from "@/lib/enterprise/visibility";
import { 组织范围of } from "@/lib/enterprise/visibility";
import { 设置范围of, 我能做什么 } from "@/lib/enterprise/settings-scope";

process.env.CRM_ENTERPRISE = "1";
const 成 = (userId: string, bizRole: string, managerId: string | null = null, line: string | null = null) => ({ userId, deptId: null, bizRole, line, managerId, dottedManagerId: null });
const 号 = (id: string) => ({ id, role: "SALES", active: true });
const 组织 = 建组织(
  ["a", "as", "am", "ad", "o", "sub", "asl", "aml", "asub", "ainl", "adot", "acs"].map(号),
  [
    成("a", "admin"), 成("as", "admin,sales"), 成("am", "admin,sales_mgr"), 成("ad", "admin,director"),
    成("o", "sales"), 成("sub", "sales", "am"), 成("asl", "admin,sales", null, "外贸"), 成("aml", "admin,sales_mgr", null, "外贸"),
    成("asub", "sales", "aml", "外贸"), 成("ainl", "sales", "aml", "内贸"), { ...成("adot", "sales", null, "内贸"), dottedManagerId: "aml" },
    成("acs", "admin,coach,sales"),
  ],
  [],
);
const 谁 = (id: string) => ({ id, role: "SALES" });
const [a, as, am, ad, o, sub, asl] = ["a", "as", "am", "ad", "o", "sub", "asl"].map(谁);

describe("P-角色-02 存角色：可兼销售、销管；不兼总管理", () => {
  it("组合判定：销售、销管能存；总管理、别的角色不行；教练照旧", () => {
    expect(角色组合问题(["admin"])).toBeNull();
    expect(角色组合问题(["admin", "sales"])).toBeNull();
    expect(角色组合问题(["admin", "sales_mgr"])).toBeNull();
    expect(角色组合问题(["admin", "sales", "sales_mgr"])).toBeNull();
    expect(角色组合问题(["admin", "coach", "sales"])).toBeNull();
    expect(角色组合问题(["admin", "director"])).toBe("管理员不兼总管理");
    expect(角色组合问题(["director", "admin", "sales"])).toBe("管理员不兼总管理");
    for (const r of ["marketing_mgr", "channel_ops", "project_ops"]) expect(角色组合问题(["admin", r])).toMatch(/只能兼销售、销售管理/);
  });
  it("只读判定：单身份是；兼销售 / 销管不是；兼总管理不是（总管理压过）", () => {
    expect(是只读角色们(["admin"])).toBe(true);
    expect(是只读角色们(["admin", "coach"])).toBe(true);
    expect(是只读角色们(["admin", "sales"])).toBe(false);
    expect(是只读角色们(["admin", "sales_mgr"])).toBe(false);
    expect(是只读角色们(["admin", "director"])).toBe(false);
    expect(是兼管理员们(["admin", "sales"])).toBe(true);
    expect(是兼管理员们(["admin"])).toBe(false);
    expect(是兼管理员们(["admin", "director", "sales"])).toBe(false);
    expect(是兼管理员们(["sales"])).toBe(false);
  });
  it("组织里：只读角色 / 兼管理员 各身份", () => {
    expect([a, as, am, ad].map((x) => 只读角色(x, 组织))).toEqual([true, false, false, false]);
    expect([a, as, am, ad].map((x) => 是兼管理员(x, 组织))).toEqual([false, true, true, false]);
  });
});

describe("看：管理员给的看全部，兼销售 / 销管也有；设了业务线的按线", () => {
  const 别的 = { ownerId: "o", 已加入: [] as string[] };
  it("能看别人的项目：四种身份都看得到（总管理本来就看全部）", () => {
    for (const x of [a, as, am, ad]) expect(能看项目(x, 别的, 组织)).toBe(true);
    expect(能看项目(sub, 别的, 组织)).toBe(false);
  });
  it("看全部：单身份是 能看全部；兼的是 管理员看全部（不是 能看全部，那个管写）", () => {
    expect(能看全部(a, 组织)).toBe(true);
    expect(能看全部(as, 组织)).toBe(false);
    expect(管理员看全部(as, 组织)).toBe(true);
    expect(兼看全部(am, 组织)).toBe(true);
    expect(管理员看全部(asl, 组织)).toBe(false); // 设了业务线：按线只看，不是看全部
    expect(兼看全部(o, 组织)).toBe(false);
  });
  it("设了「只看某人」的兼管理员：不给看全部（限制不因并集失效），详情、提成、看板范围都不放开", () => {
    const 只看 = { ...组织, 只看某人: new Map([["as", "o"]]) };
    expect(管理员看全部(as, 组织)).toBe(true); // 对照：没设时照给
    expect(管理员看全部(as, 只看)).toBe(false);
    expect(兼看全部(as, 只看)).toBe(false);
    // 详情：别人（非他盯的那个人）负责的项目看不到；盯的人负责的看得到
    expect(能看项目(as, { ownerId: "sub", 已加入: [] as string[] }, 只看)).toBe(false);
    expect(能看项目(as, { ownerId: "o", 已加入: [] as string[] }, 只看)).toBe(true);
  });
  it("列表范围：单身份不限定；兼的读到所有成员、写只有自己 / 实线下属；总管理不限定", () => {
    expect(组织范围of(组织, null, "a")).toBeNull();
    expect(组织范围of(组织, null, "ad")).toBeNull();
    const r = 组织范围of(组织, null, "as");
    expect(r?.写).toEqual(["as"]);
    expect(new Set(r?.读)).toEqual(new Set(["a", "as", "am", "ad", "o", "sub", "asl", "aml", "asub", "ainl", "adot", "acs"]));
    expect(new Set(组织范围of(组织, null, "am")?.写)).toEqual(new Set(["am", "sub"]));
  });
  it("设了业务线的兼销售 / 销管：只看这条线（写只有自己），不是看全部", () => {
    const r = 组织范围of(组织, null, "asl");
    expect(r?.写).toEqual(["asl"]);
    expect(r?.读).toEqual(expect.arrayContaining(["asl", "aml"]));
    expect(r?.读).not.toContain("o");
    // 3.1b 审后必改 2：兼销管设了线 = 写范围同普通销管（自己 + 实线下属，按线滤），读另并入本线
    const m = 组织范围of(组织, null, "aml");
    expect(new Set(m?.写)).toEqual(new Set(["aml", "asub"]));
    expect(m?.读).toEqual(expect.arrayContaining(["aml", "asub", "asl"]));
    expect(m?.读).not.toContain("o");
  });
  it("兼销管设了线、实线下属不在这条线的：下属不进写（按线滤，同普通销管）；虚线下属可读不可写", () => {
    expect(组织范围of(组织, null, "aml")?.写).not.toContain("ainl");
    expect(组织范围of(组织, null, "aml")?.读).toContain("adot");
    expect(组织范围of(组织, null, "aml")?.写).not.toContain("adot");
  });
  it("兼管理员的同事只读话：管理员兼销售 / 销售管理", () => {
    expect(管理员同事只读话).toContain("管理员兼销售 / 销售管理");
  });
});

describe("P-判定-02 编辑：兼的按所兼角色，自己负责的能编，别人的不能", () => {
  it("单身份：自己（被指定负责人也）不能编", () => {
    expect(能编辑项目(a, { ownerId: "a" }, 组织)).toBe(false);
  });
  it("兼销售 / 兼销管：自己负责的能编；别人负责的不能（销管的下属也不能编，P-转-01 ② 才能转）", () => {
    for (const x of [as, am]) {
      expect(能编辑项目(x, { ownerId: x.id }, 组织)).toBe(true);
      expect(能编辑项目(x, { ownerId: "o" }, 组织)).toBe(false);
    }
    expect(能编辑项目(am, { ownerId: "sub" }, 组织)).toBe(false);
    expect(能改客户(as, { salesOwnerId: "as", 在公海: false }, 组织)).toBe(true);
    expect(能改客户(as, { salesOwnerId: "o", 在公海: false }, 组织)).toBe(false);
    expect(能改客户(a, { salesOwnerId: "a", 在公海: false }, 组织)).toBe(false);
  });
  it("兼总管理：总管理压过，不是只读（当系统管理员）", () => {
    expect(是系统管理员(ad, 组织)).toBe(true);
    expect(只读角色(ad, 组织)).toBe(false);
  });
  it("公海里没有负责人的不能编，先领", () => {
    expect(能编辑项目(as, { ownerId: "as", pooledAt: new Date(0) }, 组织)).toBe(false);
  });
});

describe("P-转-01 转让：兼的按所兼角色", () => {
  it("单身份不能转；兼销售 / 销管转自己负责的、销管转实线直属下属的；别人的不能转", () => {
    expect(能转让项目(a, { ownerId: "a" }, 组织)).toBe(false);
    expect(能转让项目(a, { ownerId: "o" }, 组织)).toBe(false);
    expect(能转让项目(as, { ownerId: "as" }, 组织)).toBe(true);
    expect(能转让项目(as, { ownerId: "o" }, 组织)).toBe(false);
    expect(能转让项目(am, { ownerId: "sub" }, 组织)).toBe(true);
    expect(能转让项目(am, { ownerId: "o" }, 组织)).toBe(false);
    expect(能转让客户(a, { salesOwnerId: "o", 在公海: false }, 组织)).toBe(false);
    expect(能转让客户(as, { salesOwnerId: "as", 在公海: false }, 组织)).toBe(true);
    expect(能转让客户(as, { salesOwnerId: "o", 在公海: false }, 组织)).toBe(false);
    expect(能转让客户(am, { salesOwnerId: "sub", 在公海: false }, 组织)).toBe(true);
  });
});

describe("P-转-08 接手人：单纯的只读管理员不行，兼销售 / 销管的可以当", () => {
  it("能当负责人、公海分配 / 离职交接的接手人", () => {
    expect(能当负责人(组织, "a")).toBe(false);
    expect(不能当负责人话(组织, "a")).toBe("管理员只读，不能当负责人");
    for (const id of ["as", "am", "asl"]) {
      expect(能当负责人(组织, id)).toBe(true);
      expect(公海分不给话(a, 组织, id)).toBeNull();
    }
    expect(公海分不给话(o, 组织, "a")).toBe("管理员只读，不能当负责人");
  });
});

describe("P-公海-01 领公海：单纯的只读管理员不能领，兼销售 / 销管的能领", () => {
  it("领、新建和领取", () => {
    expect(能领公海(a, 组织)).toBe(false);
    expect(能新建和领取(a, 组织)).toBe(false);
    for (const x of [as, am]) {
      expect(能领公海(x, 组织)).toBe(true);
      expect(能新建和领取(x, 组织)).toBe(true);
    }
    expect(能领公海(ad, 组织)).toBe(true); // 总管理本来就能领
  });
});

describe("后台设置、导入导出仍拦：兼的也只给总管理", () => {
  it("进设置 / 改后台设置：只读管理员、兼销售、兼销管都不行", () => {
    for (const x of [a, as, am]) {
      expect(能进设置(x, 组织)).toBe(false);
      expect(能改后台设置(x, 组织)).toBe(false);
    }
    expect(设置范围of(a, 组织, true)).toMatchObject({ 身份: "只读管理员", 可看: false, 可改: false });
    expect(设置范围of(as, 组织, true)).toMatchObject({ 可看: false, 可改: false, 只个人: true });
    expect(设置范围of(am, 组织, true)).toMatchObject({ 可看: false, 可改: false, 只个人: true });
  });
  it("管理员类别：兼的按所兼角色（销售 = 没有类别，新建只给自己；销管 = 销售管理），单身份仍是「管理员」（只读）", () => {
    expect(管理员类别of(组织, "a")).toBe("管理员");
    expect(管理员类别of(组织, "as")).toBeNull();
    expect(管理员类别of(组织, "am")).toBe("销售管理");
  });
});

describe("3.1b 审后必改 1：分配方式「谁能用」——兼管理员不再一票放行，按所兼角色并集", () => {
  it("admin + sales 用「指定」被拦（销售不在指定名单）；admin + sales_mgr 能用；单身份管理员、总管理照旧都能用", () => {
    expect(能用分配方式(组织, as, 分配方式id.指定, {})).toBe(false);
    expect(能用分配方式(组织, am, 分配方式id.指定, {})).toBe(true);
    expect(能用分配方式(组织, a, 分配方式id.指定, {})).toBe(true);
    expect(能用分配方式(组织, ad, 分配方式id.指定, {})).toBe(true);
    // 销售本来能用的（暂不分配、个人自持）兼了也能用
    expect(能用分配方式(组织, as, 分配方式id.暂不分配, {})).toBe(true);
    expect(能用分配方式(组织, as, 分配方式id.个人自持, {})).toBe(true);
  });
});

describe("3.1b 审后建议 5：admin + coach + sales 电话（钉住现状）", () => {
  // 现状：不是纯教练（按教练字段 假、电话不固定藏），也不是兼教练（兼教练 要求没有 admin，coach-union-phone 返回 null 不走按客户放行）；
  // 兼管理员 判真，电话按字段权限里所兼销售的级别走（并集），不额外按教练打码。以后要改口径先改这里。
  it("按教练字段 假、兼教练 假、兼管理员 真", () => {
    const 们 = ["admin", "coach", "sales"];
    expect(按教练字段(们)).toBe(false);
    expect(是兼教练们(们)).toBe(false);
    expect(是兼管理员们(们)).toBe(true);
    expect(是只读角色们(们)).toBe(false);
    expect(角色组合问题(们)).toBeNull();
    // 对照：admin + coach（没兼销售）仍按教练固定藏电话
    expect(按教练字段(["admin", "coach"])).toBe(true);
  });
});

describe("3.1b 审后建议：设线兼管理员本线之外不截住详情（本线放开看得到，P-转-42）", () => {
  const aml = 谁("aml");
  const 待分配 = { ownerId: "o", creatorId: "o", bizLine: "暂不分配", phase: "线索", awaitAssignAt: new Date(0), scheduledAssignAt: null, pooledAt: null, result: null, deletedAt: null } as never;
  const 开着 = { ...组织, 线索分配开着: true } as typeof 组织;
  it("设线兼销管：负责人不在本线、待分配里「暂不分配」的新线索，详情看得到；内贸线的看不到", () => {
    expect(能看项目(aml, 待分配, 开着)).toBe(true);
    expect(能看项目(aml, { ...(待分配 as object), bizLine: "内贸" } as never, 开着)).toBe(false);
    // 开关关着不放
    expect(能看项目(aml, 待分配, { ...组织, 线索分配开着: false } as typeof 组织)).toBe(false);
  });
  it("单身份设线管理员（没兼销管）照旧只看本线：同一条待分配看不到", () => {
    const 线管只读 = 建组织(["x", "o"].map(号), [成("x", "admin", null, "外贸"), 成("o", "sales")], []);
    expect(能看项目(谁("x"), 待分配, { ...线管只读, 线索分配开着: true } as typeof 线管只读)).toBe(false);
  });
});

describe("3.1b 阶段二：「我能做什么」兼管理员按并集，不自相矛盾", () => {
  const 事们 = (角色: string[]) => new Map(我能做什么(角色, 设置范围of(谁(角色[0] === "admin" ? "am" : "o"), 组织, true).身份, false).map((x) => [x.事, x]));
  it("管理员兼销售：看全部能、改自己负责的能、导入导出 / 后台设置不能；没有「改任何数据：不能」「当负责人：不能」", () => {
    const m = 事们(["admin", "sales"]);
    expect(m.get("看全部客户和项目")?.能).toBe(true);
    expect(m.get("改自己负责的客户和项目")?.能).toBe(true);
    expect(m.get("导入导出")?.能).toBe(false);
    expect(m.get("进后台设置")?.能).toBe(false);
    expect(m.has("改任何数据")).toBe(false);
    expect(m.has("当负责人、接交接")).toBe(false);
  });
  it("管理员兼销管同；单身份管理员仍写「改任何数据：不能」「当负责人：不能」", () => {
    expect(事们(["admin", "sales_mgr"]).get("给下属设线索配额")?.能).toBe(true);
    const 单 = 我能做什么(["admin"], "只读管理员", false);
    expect(单.find((x) => x.事 === "改任何数据")?.能).toBe(false);
    expect(单.find((x) => x.事 === "当负责人、接交接")?.能).toBe(false);
  });
  it("设线管理员按线显示：设线兼管理员、设线单身份管理员都写「看本线客户和项目」，不再写「看全部」", () => {
    const 兼 = 我能做什么(["admin", "sales_mgr"], "只读管理员", true);
    expect(兼.find((x) => x.事 === "看本线客户和项目")?.能).toBe(true);
    expect(兼.some((x) => x.事 === "看全部客户和项目")).toBe(false);
    expect(兼.find((x) => x.事 === "看本线客户和项目")?.注).toContain("按所兼角色");
    const 单 = 我能做什么(["admin"], "只读管理员", true);
    expect(单.find((x) => x.事 === "看本线客户和项目")?.能).toBe(true);
    expect(单.some((x) => x.事 === "看全部客户和项目")).toBe(false);
    const 教 = 我能做什么(["admin", "coach"], "只读管理员", true);
    expect(教.some((x) => x.事 === "看全部客户和项目")).toBe(false);
    expect(教.find((x) => x.事 === "看本线客户和项目")?.能).toBe(true);
    expect(我能做什么(["admin"], "只读管理员", false).some((x) => x.事 === "看全部客户和项目")).toBe(true);
  });
});
