/** 话术小包：线索验证步名在 AI 查数里换现在的叫法、筛选两种说法都认（T-0897）；公海无效客户按谁在看说话（T-0896）；退回公海没退成按真实状态说（T-0942） */
import { describe, it, expect } from "vitest";
import { 校验规格, 编译 } from "@/lib/agent/query";
import { query_records说明 } from "@/lib/agent/tools";
import { 步存名们 } from "@/lib/project-core/lead-verify-words";
import { 公海建项目话, 没退成话 } from "@/lib/project-core/pool-rules";

const 查 = (运算: string, 值: unknown) => JSON.stringify(编译(校验规格({ 表: "线索验证", 条件: [{ 字段: "待办", 运算, 值 }] })).where);

describe("AI 查数「待谁处理」（T-0897）", () => {
  it("新叫法换成存库的键去查，旧说法照认；一个叫法对几个键的都查", () => {
    expect(步存名们("管理员复核")).toEqual(["市场复核"]);
    expect(步存名们("市场复核")).toEqual(["市场复核"]);
    expect(步存名们("负责人判定").sort()).toEqual(["初判", "销售初判"].sort());
    expect(步存名们("没这一步")).toEqual(["没这一步"]);
  });
  it("等于、不等于、属于、包含都换", () => {
    expect(查("等于", "管理员复核")).toContain('"in":["市场复核"]');
    expect(查("不等于", "负责人确认")).toContain('"notIn":["销售终验"]');
    expect(查("属于", ["管理员复核", "管理员最终确认"])).toContain('"in":["市场复核","总管理终判"]');
    expect(查("包含", "管理员")).toContain('"in":["市场复核","总管理终判"]');
    expect(查("包含", "终验")).toContain('"in":["销售终验"]');
  });
  it("带「待 / 等」的说法、页面上那句整话都认；问「验证状态」落到「待谁处理」", () => {
    for (const v of ["待负责人确认", "等负责人确认", "等待负责人确认", "管理员判有效，等负责人确认"]) {
      expect(查("等于", v), v).toContain('"in":["销售终验"]');
      expect(查("包含", v), v).toContain('"in":["销售终验"]');
    }
    for (const 字段 of ["验证状态", "状态", "当前步骤"])
      expect(JSON.stringify(编译(校验规格({ 表: "线索验证", 条件: [{ 字段, 运算: "等于", 值: "待负责人确认" }] })).where), 字段).toContain('"pending":{"in":["销售终验"]}');
  });
  it("值不是整步名时按包含认：待复核、待确认、待最终确认（T-0965）", () => {
    for (const [v, 键] of [["待复核", '["市场复核"]'], ["待确认", '["销售终验","总管理终判"]'], ["待最终确认", '["总管理终判"]']] as const) {
      expect(查("等于", v), v).toContain(`"in":${键}`);
      expect(查("不等于", v), v).toContain(`"notIn":${键}`);
      expect(查("属于", [v]), v).toContain(`"in":${键}`);
    }
  });
  it("认不出的值报错、提示改查「验证结果」，不静默得 0 条（T-0965）", () => {
    for (const 运算 of ["等于", "不等于", "包含"]) for (const v of ["有效线索", "已完成", "待验证"]) expect(() => 查(运算, v), `${运算} ${v}`).toThrow(/验证结果/);
    expect(() => 查("属于", ["待复核", "有效线索"])).toThrow(/有效线索.*验证结果/);
  });
  it("工具说明里告诉模型「待负责人确认」查哪张表、哪个字段", () => {
    expect(query_records说明(true)).toMatch(/线索验证.*待谁处理.*负责人确认/);
  });
});

describe("公海里的客户点「新建项目」（T-0896）", () => {
  it("能恢复的人说先点「恢复」，不能的说找系统管理员，没标无效的说先领取", () => {
    expect(公海建项目话({ 无效: true, 能恢复: true })).toBe("这位客户标了无效，先点「恢复」再建项目");
    expect(公海建项目话({ 无效: true, 能恢复: false })).toBe("标了无效，要系统管理员先恢复");
    expect(公海建项目话({ 能恢复: true })).toBe("这位客户在公海里，先领取再建项目");
  });
});

it("退回没退成：确已在公海、已不在名下分开说（T-0942）", () => {
  expect(没退成话({ unchanged: 1 })).toBe("已经在公海里了，刷新看看");
  expect(没退成话({ unchanged: 0 })).toBe("这位客户已经不在你名下了，刷新看看");
});
