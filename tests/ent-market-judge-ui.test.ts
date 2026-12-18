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
