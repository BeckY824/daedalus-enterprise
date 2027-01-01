/**
 * 6.3 教练范围收窄（coach-scope.ts）纯函数用例：组织在内存里造，不碰库。
 * 名单内外 / 空名单 / 开关关 / 兼角色并集 / 停用的人 / 转给别人后按新负责人 / 公海 / 自己入组 / 直链判定 / 我带的人 / AI 注明句 / 管理员那一半不动。
 */
import { describe, it, expect } from "vitest";
process.env.CRM_ENTERPRISE = "1";
import { 建组织, type 组织 } from "@/lib/project-core/org-core";
import { 填教练范围, 解教练范围名单, 教练范围人们, 教练看得到负责人, 教练结项修正, 教练名单内项目, AI范围注, 能加进教练名单, 名单展开后人数, 教练范围开关key, 教练范围名单key } from "@/lib/enterprise/coach-scope";
import { 能看项目, 能看全部, 兼看全部, 兼读全部, 教练看全部 } from "@/lib/enterprise/permissions";
import { 组织范围of, 回显可见 } from "@/lib/enterprise/visibility";
import { 我带的人 } from "@/packs/coach/lib/coach-desk";
import { 能申请入组 } from "@/lib/project/db";
import { 复盘负责人of } from "@/lib/project/board-member";

const 成 = (userId: string, bizRole: string, managerId: string | null = null) => ({ userId, deptId: null, bizRole, line: null, managerId, dottedManagerId: null });
const 号 = (id: string, active = true) => ({ id, role: "SALES", active });
const 谁 = (id: string) => ({ id, role: "SALES" });

/** 在职：纯教练 c、兼销售管理的教练 cm（下属 s2）、兼总管理的教练 cd、销售 s1 s2 s3、总管理 boss；停用：old */
const 造 = (名单: Record<string, string[]> | null, 开 = true): 组织 => {
  const org = 建组织(
    [号("c"), 号("cm"), 号("cd"), 号("s1"), 号("s2"), 号("s3"), 号("boss"), 号("old", false)],
    [成("c", "coach"), 成("cm", "coach,sales_mgr"), 成("cd", "coach,director"), 成("s1", "sales"), 成("s2", "sales", "cm"), 成("s3", "sales"), 成("boss", "director"), 成("old", "sales")],
    [],
  );
  return 填教练范围(org, 开, 名单 ? JSON.stringify(名单) : null);
};
const 项目 = (ownerId: string, 改: Record<string, unknown> = {}) => ({ ownerId, pooledAt: null, 已加入: [] as string[], ...改 }) as never;

describe("名单解析", () => {
  it("坏数据当空；去重、去空、去掉自己；空数组不留", () => {
    expect(解教练范围名单(null).size).toBe(0);
    expect(解教练范围名单("不是json").size).toBe(0);
    expect(解教练范围名单("[1,2]").size).toBe(0);
    const m = 解教练范围名单(JSON.stringify({ c: ["s1", "s1", " s2 ", "", "c", 5], x: [] }));
    expect(m.get("c")).toEqual(["s1", "s2"]);
    expect(m.has("x")).toBe(false);
  });
  it("键名固定（上线脚本、设置页按它写）", () => {
    expect(教练范围开关key).toBe("enterprise.coach_scope.on");
    expect(教练范围名单key).toBe("enterprise.coach_scope.map");
  });
});

describe("开关关 = 和现状逐处一致", () => {
  const org = 造({ c: ["s1"], cm: ["s1"] }, false);
  it("org 上不挂名单，教练照旧看全部", () => {
    expect(org.教练范围).toBeUndefined();
    expect(教练范围人们(org, "c")).toBeNull();
    expect(能看全部(谁("c"), org)).toBe(true);
    expect(能看项目(谁("c"), 项目("s3"), org)).toBe(true);
    expect(组织范围of(org, null, "c")).toBeNull();
    expect(new Set(组织范围of(org, null, "cm")?.读)).toEqual(new Set(["c", "cm", "cd", "s1", "s2", "s3", "boss"]));
    expect(兼读全部(谁("cm"), org)).toBe(true);
    expect(教练看得到负责人(org, "c", "s3")).toBe(true);
    expect(AI范围注(org, "c")).toBeNull();
  });
});

describe("名单内外（纯教练）", () => {
  const org = 造({ c: ["s1", "old"] });
  it("名单内的人负责的看得到，名单外的看不到", () => {
    expect(教练范围人们(org, "c")).toEqual(new Set(["s1", "old"]));
    expect(能看项目(谁("c"), 项目("s1"), org)).toBe(true);
    expect(能看项目(谁("c"), 项目("s3"), org)).toBe(false);
    expect(能看全部(谁("c"), org)).toBe(false);
  });
  it("停用的人在名单里照认；不在名单里的停用的人不再自动看到", () => {
    expect(能看项目(谁("c"), 项目("old"), org)).toBe(true);
    const 没设 = 造({ c: ["s1"] });
    expect(能看项目(谁("c"), 项目("old"), 没设)).toBe(false);
  });
  it("公海照常看；自己入组的项目照组员看", () => {
    expect(能看项目(谁("c"), 项目("s3", { pooledAt: new Date(0) }), org)).toBe(true);
    expect(能看项目(谁("c"), 项目("s3", { 已加入: ["c"] }), org)).toBe(true);
  });
  it("转给别人后按新负责人算：新负责人不在名单里就看不到，换回名单里的就看到", () => {
    expect(能看项目(谁("c"), 项目("s1"), org)).toBe(true);
    expect(能看项目(谁("c"), 项目("s2"), org)).toBe(false);
  });
  it("只认现在的负责人：名单里的人的下属 / 组员不算", () => {
    const o = 造({ cm: ["s3"] });
    expect(能看项目(谁("cm"), 项目("s3"), o)).toBe(true);
    expect(能看项目(谁("c"), 项目("s3", { 已加入: ["s1"] }), org)).toBe(false);
  });
  it("直链判定：教练看得到负责人（自己、名单内 true，名单外 false）", () => {
    expect(教练看得到负责人(org, "c", "c")).toBe(true);
    expect(教练看得到负责人(org, "c", "s1")).toBe(true);
    expect(教练看得到负责人(org, "c", "s3")).toBe(false);
    expect(教练看得到负责人(org, "c", null)).toBe(false);
    expect(教练看得到负责人(org, "s1", "s3")).toBe(true); // 不是教练：不管
  });
  it("列表范围：读 = 自己 + 名单里的人，不再是不限定", () => {
    const r = 组织范围of(org, null, "c");
    expect(new Set(r?.读)).toEqual(new Set(["c", "s1", "old"]));
    expect(r?.写).toEqual(["c"]);
  });
});

describe("空名单 / 没设名单 / 管理员一票", () => {
  it("开关开着、名单为空或没这个人 = 空集合（E-1220：看不到任何人的，只剩公海 / 自己入组的）", () => {
    for (const org of [造({ c: [] }), 造({ cm: ["s1"] }), 造({})]) {
      expect(教练范围人们(org, "c")).toEqual(new Set());
      expect(能看项目(谁("c"), 项目("s3"), org)).toBe(false);
      expect(能看项目(谁("c"), 项目("s3", { pooledAt: new Date(0) }), org)).toBe(true);
      expect(能看项目(谁("c"), 项目("s3", { 已加入: ["c"] }), org)).toBe(true);
      expect(教练看得到负责人(org, "c", "s1")).toBe(false);
      const r = 组织范围of(org, null, "c");
      expect(r?.读 ?? r?.写).toEqual(["c"]);
    }
  });
  it("兼销售管理、没设人的教练：只剩原范围（自己 + 下属），不再看全部", () => {
    const org = 造({ c: ["s1"] });
    expect(教练范围人们(org, "cm")).toEqual(new Set());
    expect(能看项目(谁("cm"), 项目("s2"), org)).toBe(true);
    expect(能看项目(谁("cm"), 项目("s3"), org)).toBe(false);
  });
  it("兼总管理的教练不收窄（本来就看全部）；非教练设了名单也不起作用", () => {
    const org = 造({ cd: ["s1"], s1: ["s3"] });
    expect(教练范围人们(org, "cd")).toBeNull();
    expect(教练范围人们(org, "s1")).toBeNull();
    expect(能看项目(谁("cd"), 项目("s3"), org)).toBe(true);
  });
});

describe("兼角色并集（P-教练-25）", () => {
  const org = 造({ cm: ["s1"] });
  it("兼销售管理的教练 = 自己 + 下属 + 名单里的人；别人的看不到", () => {
    expect(能看项目(谁("cm"), 项目("cm"), org)).toBe(true);
    expect(能看项目(谁("cm"), 项目("s2"), org)).toBe(true); // 实线下属
    expect(能看项目(谁("cm"), 项目("s1"), org)).toBe(true); // 名单
    expect(能看项目(谁("cm"), 项目("s3"), org)).toBe(false);
    const r = 组织范围of(org, null, "cm");
    expect(new Set(r?.读 ?? r?.写)).toEqual(new Set(["cm", "s2", "s1"]));
    expect(r?.写).toEqual(["cm", "s2"]);
  });
  it("管理员那一半不动：兼读全部 对设了名单的教练是 false，兼看全部（统计）仍 true", () => {
    expect(教练看全部(谁("cm"), org)).toBe(true);
    expect(兼看全部(谁("cm"), org)).toBe(true);
    expect(兼读全部(谁("cm"), org)).toBe(false);
  });
  it("统计不收：复盘负责人of 对设了名单的兼教练仍回 null（Even：统计看板、数据页汇总不收）", () => {
    expect(复盘负责人of(org, "cm")).toBeNull();
  });
});

describe("筛选框回显、我带的人、申请入组、AI 注明", () => {
  const org = 造({ c: ["s1"], cm: ["s1"] });
  it("客户页「负责人」筛选框：名单内回显，名单外不回显", () => {
    expect(回显可见(org, "c", "s1", true)).toBe(true);
    expect(回显可见(org, "c", "s3", true)).toBe(false);
    expect(回显可见(org, "cm", "s3", true)).toBe(false);
    expect(回显可见(org, "cm", "s1", true)).toBe(true);
  });
  it("我带的人（能力矩阵范围）：纯教练只剩名单里的销售；开着开关没设名单的教练一个人都没有", () => {
    expect(我带的人(谁("c"), org).map((x) => x.id)).toEqual(["s1"]);
    const 空 = 造({ c: [] });
    expect(我带的人(谁("c"), 空).map((x) => x.id).sort()).toEqual([]);
  });
  it("我带的人：兼销售管理的教练 = 下属 + 名单（并集）", () => {
    expect(我带的人(谁("cm"), org).map((x) => x.id).sort()).toEqual(["s1", "s2"]);
  });
  it("申请入组按钮只在范围内项目上出现", () => {
    const p = (ownerId: string) => ({ ownerId, pooledAt: null, result: null });
    expect(能申请入组(谁("c"), p("s1"), org, false)).toBe(true);
    // E-1220 审后修：「申请入组」只看有没有进得了详情（范围外的人点不进去），不再另按负责人在不在名单里拦；兼销管在下属项目上也有
    expect(能申请入组(谁("c"), p("s3"), org, false)).toBe(true);
  });
  it("AI 汇总：收窄中的教练回答里要注明「仅限你负责范围内」，别人没有", () => {
    expect(AI范围注(org, "c")).toContain("仅限你负责范围内");
    expect(AI范围注(org, "s1")).toBeNull();
    expect(AI范围注(org, "boss")).toBeNull();
  });
});

describe("已结束项目按结束时的负责人（org.已结项转手）", () => {
  const 转手 = (名单: Record<string, string[]>) => {
    const org = 造(名单);
    org.已结项转手 = new Map([["px", { 现: "s3", 结束时: "s1" }]]);
    return org;
  };
  it("甲（s1）结束后转丙（s3）：只带甲的看得到，只带丙的看不到；没转过手的照现在的负责人", () => {
    expect(能看项目(谁("c"), 项目("s3", { id: "px" }), 转手({ c: ["s1"] }))).toBe(true);
    expect(能看项目(谁("c"), 项目("s3", { id: "px" }), 转手({ c: ["s3"] }))).toBe(false);
    expect(能看项目(谁("c"), 项目("s3", { id: "py" }), 转手({ c: ["s3"] }))).toBe(true);
    expect(教练名单内项目(转手({ c: ["s1"] }), "c", { id: "px", ownerId: "s3" })).toBe(true);
    expect(教练名单内项目(转手({ c: ["s3"] }), "c", { id: "px", ownerId: "s3" })).toBe(false);
  });
  it("数据层修正：加 = 结束时在名单、现在不在；减 = 现在在名单、结束时不在", () => {
    expect(教练结项修正(转手({ c: ["s1"] }), ["s1"])).toEqual({ 加: ["px"], 减: [] });
    expect(教练结项修正(转手({ c: ["s3"] }), ["s3"])).toEqual({ 加: [], 减: ["px"] });
    expect(教练结项修正(转手({ c: ["s2"] }), ["s2"])).toEqual({ 加: [], 减: [] });
  });
  it("A1：兼销管名单含自己下属时，下属结束后转走的项目：加看完整名单（只 里没有该下属也要补）；减只看「只」", () => {
    const org = 造({ cm: ["s2", "s3"] });
    org.已结项转手 = new Map([["px", { 现: "s1", 结束时: "s2" }], ["py", { 现: "s3", 结束时: "s1" }]]);
    // s2 是 cm 的下属（原范围），只 = [s3]（只因名单多出来的）；完整 = [s2, s3]
    expect(教练结项修正(org, ["s3"], ["s2", "s3"])).toEqual({ 加: ["px"], 减: ["py"] });
    expect(教练结项修正(org, ["s3"])).toEqual({ 加: [], 减: ["py"] }); // 旧写法漏了 px
  });
});

describe("名单加部门（E-1220 审后修：人 + 部门，含下级部门，读组织时展开）", () => {
  const 成部 = (userId: string, bizRole: string, deptId: string | null) => ({ userId, deptId, bizRole, line: null, managerId: null, dottedManagerId: null });
  const 部 = (id: string, name: string, parentId: string | null) => ({ id, name, parentId, sort: 0 });
  const 造部 = (名单: Record<string, string[]>, 改: (m: ReturnType<typeof 成部>[]) => ReturnType<typeof 成部>[] = (m) => m) => 填教练范围(
    建组织([号("c"), 号("a"), 号("b"), 号("x")], 改([成部("c", "coach", null), 成部("a", "sales", "d1"), 成部("b", "sales", "d2"), 成部("x", "sales", "d3")]), [部("d1", "一部", null), 部("d2", "一部下组", "d1"), 部("d3", "二部", null)]),
    true, JSON.stringify(名单),
  );
  it("部门项展开成该部门及下级部门的成员；和单独选的人并集；部门不在了的项当没有", () => {
    expect([...教练范围人们(造部({ c: ["dept:d1"] }), "c")!].sort()).toEqual(["a", "b"]);
    expect([...教练范围人们(造部({ c: ["dept:d2", "x"] }), "c")!].sort()).toEqual(["b", "x"]);
    expect([...教练范围人们(造部({ c: ["dept:不存在"] }), "c")!]).toEqual([]);
  });
  it("部门成员变动（挪部门）下次读组织就跟着变；教练自己在部门里不算", () => {
    expect([...教练范围人们(造部({ c: ["dept:d1"] }, (m) => m.map((x) => (x.userId === "c" ? { ...x, deptId: "d1" } : x))), "c")!].sort()).toEqual(["a", "b"]);
    expect([...教练范围人们(造部({ c: ["dept:d1"] }, (m) => m.map((x) => (x.userId === "x" ? { ...x, deptId: "d2" } : x))), "c")!].sort()).toEqual(["a", "b", "x"]);
  });
});

describe("AI 回答末尾的注明句由代码补（E-1220 三）", () => {
  it("收窄中补一句；模型已写就不重复；不收窄不补", async () => {
    const { 补范围注 } = await import("@/lib/enterprise/coach-scope");
    const 注 = AI范围注(造({ c: ["s1"] }), "c");
    expect(注).toBe("（仅限你负责范围内）");
    expect(补范围注("本月成交 3 单。", 注)).toBe("本月成交 3 单。\n\n（仅限你负责范围内）");
    expect(补范围注("本月成交 3 单（仅限你负责范围内）", 注)).toBe("本月成交 3 单（仅限你负责范围内）");
    expect(补范围注("本月成交 3 单。", AI范围注(造({ c: ["s1"] }), "s1"))).toBe("本月成交 3 单。");
    // R4：这一轮没查过数据（打招呼）不补；查过才补
    const { 本轮范围注 } = await import("@/lib/enterprise/coach-scope");
    expect(补范围注("你好，有什么能帮你？", 本轮范围注(注, 0))).toBe("你好，有什么能帮你？");
    expect(补范围注("本月成交 3 单。", 本轮范围注(注, 2))).toBe("本月成交 3 单。\n\n（仅限你负责范围内）");
  });
});

describe("152 名单判断函数", () => {
  it("能加进教练名单：在职看现角色；停用没存角色可加；停用存着非销售不可加；停用存着销售可加", () => {
    expect(能加进教练名单(true, ["sales"])).toBe(true);
    expect(能加进教练名单(true, ["sales_mgr", "marketing"])).toBe(true);
    expect(能加进教练名单(true, ["marketing"])).toBe(false);
    expect(能加进教练名单(true, [])).toBe(false);
    expect(能加进教练名单(false, undefined)).toBe(true);
    expect(能加进教练名单(false, [])).toBe(true);
    expect(能加进教练名单(false, ["marketing"])).toBe(false);
    expect(能加进教练名单(false, ["sales"])).toBe(true);
  });
  it("名单展开后人数：部门里没有销售算 0；有销售按人数；人项照数；教练自己不算；部门不存在算 0", () => {
    const 部门们 = [{ id: "d1", parentId: null }, { id: "d2", parentId: "d1" }, { id: "d3", parentId: null }];
    const 成员们 = [{ id: "c", deptId: "d1", bizRole: "coach,sales" }, { id: "s", deptId: "d2", bizRole: "sales" }, { id: "k", deptId: "d3", bizRole: "marketing" }];
    expect(名单展开后人数(["dept:d3"], "c", 成员们, 部门们)).toBe(0);
    expect(名单展开后人数(["dept:d1"], "c", 成员们, 部门们)).toBe(1);
    expect(名单展开后人数(["dept:d1", "s", "x9"], "c", 成员们, 部门们)).toBe(2);
    expect(名单展开后人数(["dept:gone"], "c", 成员们, 部门们)).toBe(0);
    expect(名单展开后人数([], "c", 成员们, 部门们)).toBe(0);
  });
});
