import { describe, expect, it } from "vitest";
import { 判定交, 判定还差, 判定还差短, 判显值, 市场分配选项, 选分配后 } from "@/lib/enterprise/market-judge-ui";

const 们 = [{ i: 0, 名: "指定分配" }, { i: 1, 名: "自动分配" }, { i: 2, 名: "别的" }, { i: 3, 名: "暂不分配" }, { i: 4, 名: "个人自持" }];

describe("判定交（只有终止才交）", () => {
  it("没选终止 = 不交；终止带原因", () => {
    expect(判定交(undefined)).toBeUndefined();
    expect(判定交({})).toBeUndefined();
    expect(判定交({ 原因: "x" })).toBeUndefined();
    expect(判定交({ 去向: "终止", 原因: "没需求" })).toEqual({ 去向: "终止", 原因: "没需求" });
    expect(判定交({ 去向: "终止" })).toEqual({ 去向: "终止", 原因: "" });
  });
});

describe("判定还差（和服务端同一份校验）", () => {
  it("要选分配方式；暂不分配要下一步；终止要原因、占位词不收", () => {
    expect(判定还差(undefined, { 分配方式: undefined, 下一步已填: true })).toMatch(/分配方式/);
    expect(判定还差(undefined, { 分配方式: 3, 下一步已填: false })).toMatch(/下一步/);
    expect(判定还差({ 去向: "终止", 原因: " " }, { 分配方式: 3, 下一步已填: false })).toMatch(/原因/);
    expect(判定还差({ 去向: "终止", 原因: "暂缓" }, { 分配方式: 3, 下一步已填: false })).toMatch(/暂不分配/);
  });
  it("齐了 = null", () => {
    expect(判定还差(undefined, { 分配方式: 0, 下一步已填: false })).toBeNull();
    expect(判定还差(undefined, { 分配方式: 1, 下一步已填: false })).toBeNull();
    expect(判定还差(undefined, { 分配方式: 3, 下一步已填: true })).toBeNull();
    expect(判定还差({ 去向: "终止", 原因: "没需求" }, { 分配方式: 3, 下一步已填: false })).toBeNull();
  });
  it("短词", () => {
    expect(判定还差短(undefined, { 分配方式: undefined, 下一步已填: true })).toBe("分配方式");
    expect(判定还差短({ 去向: "终止" }, { 分配方式: 3, 下一步已填: true })).toBe("终止原因");
    expect(判定还差短(undefined, { 分配方式: 3, 下一步已填: false })).toBe("下一步计划（暂不分配要填）");
    expect(判定还差短(undefined, { 分配方式: 1, 下一步已填: false })).toBeNull();
  });
});

describe("分配方式那一格怎么摆", () => {
  it("选项：指定 / 自动 / 暂不分配 + 终止，没有「合不合格」", () => {
    expect(市场分配选项(们).map((x) => x.value)).toEqual([0, 1, 3, "终止"]);
    expect(市场分配选项(们).map((x) => x.label)).toEqual(["指定分配", "自动分配", "暂不分配", "终止"]);
  });
  it("选终止 = 暂不分配 + 去向终止；选别的清掉终止和原因", () => {
    expect(选分配后("终止", {})).toEqual({ 稿: { 去向: "终止" }, 分配方式: 3 });
    expect(选分配后(1, { 去向: "终止", 原因: "x" })).toEqual({ 稿: { 去向: undefined, 原因: undefined }, 分配方式: 1 });
  });
  it("显示值：选了终止显示终止，否则是分配方式", () => {
    expect(判显值({ 去向: "终止" }, 3)).toBe("终止");
    expect(判显值(undefined, 3)).toBe(3);
    expect(判显值(undefined, undefined)).toBeUndefined();
  });
});

describe("指定给自己（按暂不分配记）没写下一步：话和落格", () => {
  const 自指话 = /负责人是你自己，按暂不分配记（潜客培育）：请写下一步计划；要交给销售请把负责人换成一位销售/;
  it("纯函数：指定给自己折 3 + 没下一步 = 自指话；写了下一步 = 齐", () => {
    expect(判定还差(undefined, { 分配方式: 3, 下一步已填: false, 指定给自己: true })).toMatch(自指话);
    expect(判定还差短(undefined, { 分配方式: 3, 下一步已填: false, 指定给自己: true })).toBe("下一步计划（暂不分配要填）");
    expect(判定还差(undefined, { 分配方式: 3, 下一步已填: true, 指定给自己: true })).toBeNull();
  });
  it("向导：市场成员带项目 / 只建客户两条路，差项落在「下一步计划」格、话对；终止才记「市场判定」；没选分配方式不另记", async () => {
    const { 还差们, 空稿 } = await import("@/app/(app)/projects/new/ProjectWizard");
    const 企业 = { 渠道们: [], 节点们: [], 分配方式们: 们, 市场判定: true, 是市场: true } as never;
    const 我 = "u-me";
    const 稿 = 空稿(我, "CNY", "PHONE");
    const 带项目 = { ...稿, 项目: { ...稿.项目, 分配方式: 0, ownerId: 我 } };
    const 项差 = 还差们(带项目, true, false, 企业, false, false, false, 我).filter((x) => x.格 === "下一步计划" || x.格 === "市场判定");
    expect(项差.map((x) => x.格)).toEqual(["下一步计划"]);
    expect(项差[0].话).toMatch(自指话);
    const 只建 = { ...稿, 客户负责人: 我, 只建分配: { 方式: 0 } };
    const 只差 = 还差们(只建, false, false, 企业, false, false, false, 我).filter((x) => x.格 === "下一步计划" || x.格 === "市场判定");
    expect(只差.map((x) => x.格)).toEqual(["下一步计划"]);
    expect(只差[0].话).toMatch(自指话);
    // 写了下一步 = 不差
    const 写了 = { ...带项目, 跟进: { ...带项目.跟进, 下一步: "发报价单" } };
    expect(还差们(写了, true, false, 企业, false, false, false, 我).filter((x) => x.格 === "下一步计划" || x.格 === "市场判定")).toEqual([]);
    // 终止没写原因 = 记在「市场判定」格，不落下一步计划
    const 终止 = { ...稿, 项目: { ...稿.项目, 分配方式: 3 }, 市场判定: { 去向: "终止" as const } };
    expect(还差们(终止, true, false, 企业, false, false, false, 我).filter((x) => x.格 === "下一步计划" || x.格 === "市场判定").map((x) => x.格)).toEqual(["市场判定"]);
    // 没选分配方式 = 只有「项目分配」差项，不另记市场判定 / 下一步计划
    const 没选 = { ...稿, 项目: { ...稿.项目, 分配方式: undefined } };
    expect(还差们(没选, true, false, 企业, false, false, false, 我).filter((x) => x.格 === "市场判定" || x.格 === "下一步计划")).toEqual([]);
  });
  it("T-0551 向导：开了超时回收（要下一步）选终止 + 填了原因 = 不要下一步时间 / 计划；暂不分配仍要", async () => {
    const { 还差们, 空稿 } = await import("@/app/(app)/projects/new/ProjectWizard");
    const 企业 = { 渠道们: [], 节点们: [], 分配方式们: 们, 市场判定: true, 是市场: true } as never;
    const 稿 = 空稿("u-me", "CNY", "PHONE");
    const 看 = (x: ReturnType<typeof 还差们>) => x.filter((y) => y.格 === "下一步时间" || y.格 === "下一步计划").map((y) => y.格);
    const 终止 = { ...稿, 项目: { ...稿.项目, 分配方式: 3 }, 市场判定: { 去向: "终止" as const, 原因: "客户明确不需要" } };
    expect(看(还差们(终止, true, true, 企业, false, false, false, "u-me"))).toEqual([]);
    const 培育 = { ...稿, 项目: { ...稿.项目, 分配方式: 3 } };
    expect(看(还差们(培育, true, true, 企业, false, false, false, "u-me")).sort()).toEqual(["下一步时间", "下一步计划"].sort());
    // 仅记录用的不判（不判 = true）：终止不生效，沿用必填
    expect(看(还差们(终止, true, true, 企业, false, false, true, "u-me")).length).toBeGreaterThan(0);
  });
  it("下拉：列表里没有暂不分配就不摆终止", () => {
    expect(市场分配选项(们.filter((x) => x.i !== 3)).map((x) => x.value)).toEqual([0, 1]);
  });
});
