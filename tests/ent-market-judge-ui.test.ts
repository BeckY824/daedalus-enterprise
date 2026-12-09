/** 市场判定（E-951）界面这一侧的纯函数：交给服务端的形状、还差什么、判完分配方式怎么跟着变、可选分配 */
import { describe, expect, it } from "vitest";
import { 判定交, 判定还差, 判定还差短, 判后分配方式, 判后可选分配 } from "@/lib/enterprise/market-judge-ui";

describe("判定交", () => {
  it("没判 = undefined；合格只交结论；培育不带原因；终止带原因", () => {
    expect(判定交(undefined)).toBeUndefined();
    expect(判定交({})).toBeUndefined();
    expect(判定交({ 结论: "合格", 去向: "终止", 原因: "x" })).toEqual({ 结论: "合格" });
    expect(判定交({ 结论: "不合格", 去向: "潜客培育", 原因: "x" })).toEqual({ 结论: "不合格", 去向: "潜客培育" });
    expect(判定交({ 结论: "不合格", 去向: "终止", 原因: "没需求" })).toEqual({ 结论: "不合格", 去向: "终止", 原因: "没需求" });
  });
});

describe("判定还差（和服务端同一份校验）", () => {
  it("没判 / 合格配暂不分配 / 培育没下一步 / 终止没原因 都说清", () => {
    expect(判定还差(undefined, { 分配方式: 1, 下一步已填: true })).toMatch(/合格还是不合格/);
    expect(判定还差({ 结论: "合格" }, { 分配方式: 3, 下一步已填: true })).toMatch(/分配/);
    expect(判定还差({ 结论: "不合格", 去向: "潜客培育" }, { 分配方式: 3, 下一步已填: false })).toMatch(/下一步/);
    expect(判定还差({ 结论: "不合格", 去向: "终止", 原因: " " }, { 分配方式: 3, 下一步已填: false })).toMatch(/原因/);
  });
  it("齐了 = null", () => {
    expect(判定还差({ 结论: "合格" }, { 分配方式: 0, 下一步已填: false })).toBeNull();
    expect(判定还差({ 结论: "不合格", 去向: "潜客培育" }, { 分配方式: 3, 下一步已填: true })).toBeNull();
    expect(判定还差({ 结论: "不合格", 去向: "终止", 原因: "没需求" }, { 分配方式: 3, 下一步已填: false })).toBeNull();
  });
  it("短词", () => {
    expect(判定还差短(undefined, { 分配方式: 1, 下一步已填: true })).toBe("这条合不合格");
    expect(判定还差短({ 结论: "不合格" }, { 分配方式: 3, 下一步已填: true })).toBe("不合格后去向");
    expect(判定还差短({ 结论: "不合格", 去向: "终止" }, { 分配方式: 3, 下一步已填: true })).toBe("终止原因");
    expect(判定还差短({ 结论: "不合格", 去向: "潜客培育" }, { 分配方式: 3, 下一步已填: false })).toBe("下一步计划（转潜客培育要填）");
    expect(判定还差短({ 结论: "合格" }, { 分配方式: 1, 下一步已填: false })).toBeNull();
  });
});

describe("判完分配方式跟着变", () => {
  it("不合格 = 暂不分配；合格时原来是暂不分配的清掉；其余不动", () => {
    expect(判后分配方式("不合格", 1)).toBe(3);
    expect(判后分配方式("合格", 3)).toBeUndefined();
    expect(判后分配方式("合格", 1)).toBe(1);
    expect(判后分配方式(undefined, 3)).toBe(3);
  });
  it("可选分配：没判 / 合格 = 指定、自动；不合格 = 暂不分配", () => {
    const 们 = [0, 1, 2, 3, 4].map((i) => ({ i }));
    expect(判后可选分配(undefined, 们).map((x) => x.i)).toEqual([0, 1]);
    expect(判后可选分配("合格", 们).map((x) => x.i)).toEqual([0, 1]);
    expect(判后可选分配("不合格", 们).map((x) => x.i)).toEqual([3]);
  });
});
