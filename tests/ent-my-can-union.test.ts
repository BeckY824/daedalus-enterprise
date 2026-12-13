/**
 * 设置页「我能做什么」兼多个角色：按并集写一句，不再「能」「不能」并列；和服务端真实判断逐条对拍（U-19⑤、U-02④，E-821、P-教练-25 / P-教练-27）。
 * 纯函数用例（组织在内存里造，不碰库）。
 */
import { describe, it, expect } from "vitest";
import { 建组织 } from "@/lib/enterprise/org-core";
import { 能改客户, 能编辑项目, 能当负责人, 能删除, 能转让客户, 能转让项目, 能领公海, 能改后台设置 } from "@/lib/enterprise/permissions";
import { 我能做什么 } from "@/lib/enterprise/settings-scope-data";

process.env.CRM_ENTERPRISE = "1";
const 号 = (id: string) => ({ id, role: "SALES", active: true });
const 建 = (角色: string[], 线: string | null = null) => {
  const org = 建组织([号("u")], [{ userId: "u", deptId: null, bizRole: 角色.join(","), line: 线, managerId: null, dottedManagerId: null }], []);
  return { org, me: { id: "u", role: "SALES" } };
};

/** 每个「事」对应服务端哪一句判断（我名下的客户 / 项目） */
const 对应: Record<string, (c: ReturnType<typeof 建>) => boolean> = {
  "改自己负责的客户和项目": ({ me, org }) => 能改客户(me, { salesOwnerId: "u", 在公海: false }, org) && 能编辑项目(me, { ownerId: "u" }, org),
  "改自己负责的客户": ({ me, org }) => 能改客户(me, { salesOwnerId: "u", 在公海: false }, org),
  "被指定为负责人时改项目": ({ me, org }) => 能编辑项目(me, { ownerId: "u" }, org),
  "改自己负责的项目": ({ me, org }) => 能编辑项目(me, { ownerId: "u" }, org),
  "改任何数据": ({ me, org }) => 能改客户(me, { salesOwnerId: "u", 在公海: false }, org) || 能编辑项目(me, { ownerId: "u" }, org),
  "当负责人、接交接": ({ org }) => 能当负责人(org, "u"),
  "删自己负责的客户": ({ me, org }) => 能删除(me, org, "u"),
  "删客户": ({ me, org }) => 能删除(me, org, "u"),
  "领公海客户": ({ me, org }) => 能领公海(me, org),
  "转出自己负责的项目": ({ me, org }) => 能转让项目(me, { ownerId: "u" }, org),
  "转出自己负责的客户": ({ me, org }) => 能转让客户(me, { salesOwnerId: "u", 在公海: false }, org),
  "成熟后转出给销售": ({ me, org }) => 能转让客户(me, { salesOwnerId: "u", 在公海: false }, org),
  "转让、删除": ({ me, org }) => 能转让项目(me, { ownerId: "u" }, org) || 能删除(me, org, "u"),
  "进后台设置": ({ me, org }) => 能改后台设置(me, org),
};

const 组合: [string[], string | null][] = [
  [["sales", "coach"], null], [["sales_mgr", "coach"], null], [["channel_ops", "coach"], null], [["project_ops", "coach"], null], [["marketing_mgr", "coach"], null],
  [["sales", "channel_ops"], null], [["sales", "marketing_mgr"], null], [["sales", "project_ops"], null], [["sales_mgr", "marketing_mgr"], null],
  [["channel_ops", "marketing_mgr"], null], [["project_ops", "marketing_mgr"], null], [["sales", "sales_mgr"], null],
  [["director", "sales"], "外贸"], [["director", "coach"], "外贸"], [["director", "marketing_mgr"], "外贸"],
];

describe("我能做什么：兼角色的说明和服务端判断一致", () => {
  for (const [角色, 线] of 组合) {
    it(`${角色.join(" + ")}${线 ? "（设了业务线）" : ""}：同一件事只出现一次，每条的能 / 不能都等于服务端判断`, () => {
      const c = 建(角色, 线);
      const 项 = 我能做什么(角色, "成员", !!线);
      const 事们 = 项.map((x) => x.事);
      expect(new Set(事们).size).toBe(事们.length);
      for (const x of 项) {
        const 判 = 对应[x.事];
        if (判) expect(x.能, `${x.事}`).toBe(判(c));
      }
      // 同一主题（改 / 删 / 转）不同写法也不许一能一不能并列
      const 主题 = (re: RegExp) => 项.filter((x) => re.test(x.事)).map((x) => x.能);
      for (const re of [/^改/, /^删/, /^转/]) expect(new Set(主题(re)).size, String(re)).toBeLessThanOrEqual(1);
    });
  }
});

describe("兼教练（E-821）：不再并列「销售教练只读」，电话说清按客户打码", () => {
  it("销售 + 教练：没有「改任何数据：不能」「当负责人：不能」「看提成：不能」；改自己负责的能；电话那句写别的角色看得到的不打码", () => {
    const 项 = 我能做什么(["sales", "coach"], "成员", false);
    const m = new Map(项.map((x) => [x.事, x]));
    expect(m.has("改任何数据")).toBe(false);
    expect(m.has("当负责人、接交接")).toBe(false);
    expect(m.has("看提成")).toBe(false);
    expect(m.has("导出、进后台设置")).toBe(false);
    expect(m.get("看全部客户和项目")?.能).toBe(true);
    expect(m.get("改自己负责的客户和项目")?.能).toBe(true);
    const 电话 = m.get("看客户电话");
    expect(电话?.能).toBe(true);
    expect(电话?.注).toContain("别的角色看得到的客户不打码");
    expect(JSON.stringify(项)).not.toContain("对销售教练藏");
    expect(JSON.stringify(项)).not.toContain("销售教练只读");
  });
  it("纯教练照旧：只读、电话看不到", () => {
    const m = new Map(我能做什么(["coach"], "只读管理员", false).map((x) => [x.事, x]));
    expect(m.get("改任何数据")?.能).toBe(false);
    expect(m.get("看客户电话")?.能).toBe(false);
  });
});
