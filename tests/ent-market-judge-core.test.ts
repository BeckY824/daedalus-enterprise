import { describe, expect, it } from "vitest";
import { 认市场判定, 起算后的判定, 算MQL合格率, 判合格, 判不合格, 合成建档提示, 市场终止成功提示, 终止占位话, 自指话 } from "@/lib/enterprise/market-judge-core";

// 固定毫秒常量（不写日历日期）：起算时刻 T0，之后 / 之前各偏一小时
const T0 = 1_000_000_000_000;
const H = 3_600_000;
const 之后 = new Date(T0 + H);
const 之前 = new Date(T0 - H);

// P-渠道-25
describe("认市场判定（合格 / 不合格按去向推出，Even 12-18）", () => {
  it("开关关着：不认、不拦，行为同现在", () => {
    expect(认市场判定(false, null, { 分配方式: 3, 下一步已填: false })).toEqual({ ok: true, 判: null });
    expect(认市场判定(false, { 结论: "乱写" }, { 分配方式: 0, 下一步已填: false })).toEqual({ ok: true, 判: null });
  });
  it("不交任何判定也能建：指定 / 自动分配 = 推出合格", () => {
    expect(认市场判定(true, null, { 分配方式: 0, 下一步已填: false })).toEqual({ ok: true, 判: { 结论: 判合格, 去向: null } });
    expect(认市场判定(true, undefined, { 分配方式: 1, 下一步已填: false })).toEqual({ ok: true, 判: { 结论: 判合格, 去向: null } });
  });
  it("老前端仍交结论：以推出的为准、不报错", () => {
    expect(认市场判定(true, { 结论: 判不合格, 去向: "潜客培育" }, { 分配方式: 1, 下一步已填: false })).toEqual({ ok: true, 判: { 结论: 判合格, 去向: null } });
    expect(认市场判定(true, { 结论: 判合格 }, { 分配方式: 3, 下一步已填: true })).toEqual({ ok: true, 判: { 结论: 判不合格, 去向: "潜客培育" } });
  });
  it("暂不分配 = 不合格·潜客培育（下一步必填）", () => {
    expect(认市场判定(true, null, { 分配方式: 3, 下一步已填: true })).toEqual({ ok: true, 判: { 结论: 判不合格, 去向: "潜客培育" } });
    expect(认市场判定(true, null, { 分配方式: 3, 下一步已填: false }).ok).toBe(false);
  });
  it("没选分配方式 / 别的分配方式被拦", () => {
    expect(认市场判定(true, null, { 分配方式: -1, 下一步已填: true }).ok).toBe(false);
    expect(认市场判定(true, null, { 分配方式: 4, 下一步已填: true }).ok).toBe(false);
  });
  it("终止 = 不合格·终止：原因必填、占位词拦、分配方式要是暂不分配", () => {
    expect(认市场判定(true, { 去向: "终止", 原因: " 客户明确不需要 " }, { 分配方式: 3, 下一步已填: false })).toEqual({ ok: true, 判: { 结论: 判不合格, 去向: "终止", 原因: "客户明确不需要" } });
    expect(认市场判定(true, { 去向: "终止" }, { 分配方式: 3, 下一步已填: false }).ok).toBe(false);
    expect(认市场判定(true, { 去向: "终止", 原因: "  " }, { 分配方式: 3, 下一步已填: false }).ok).toBe(false);
    expect(认市场判定(true, { 去向: "终止", 原因: "x" }, { 分配方式: 1, 下一步已填: false }).ok).toBe(false);
    for (const 词 of ["稍等", "暂缓", "等等", " 稍等一下 ", "暂缓，", "等等再说"]) {
      expect(认市场判定(true, { 去向: "终止", 原因: 词 }, { 分配方式: 3, 下一步已填: false }), 词).toEqual({ ok: false, error: 终止占位话 });
    }
    // 真原因里带这些字不算占位
    expect(认市场判定(true, { 去向: "终止", 原因: "客户说要等等看到明年再说，现在没预算" }, { 分配方式: 3, 下一步已填: false }).ok).toBe(true);
  });
});

describe("MQL 合格率（市场判定）", () => {
  const 行 = [
    { projectId: "a", verdict: 判合格, at: 之后 },
    { projectId: "b", verdict: 判不合格, at: 之后 },
    { projectId: "c", verdict: 判合格, at: 之前 }, // 起算时刻前：不计
    { projectId: "d", verdict: "有效", at: 之后 }, // 不是市场判定的值：不计
  ];
  it("起算时刻前的不进分母；未判不进分母", () => {
    const m = 起算后的判定(行, new Date(T0));
    expect([...m.keys()].sort()).toEqual(["a", "b"]);
    expect(算MQL合格率(m)).toEqual({ 合格: 1, 已判: 2, 率: 0.5 });
  });
  it("同一项目取最近一次；按渠道的项目范围圈；一条没判 = null", () => {
    const m = 起算后的判定([...行, { projectId: "b", verdict: 判合格, at: new Date(T0 + 2 * H) }], new Date(T0));
    expect(算MQL合格率(m, ["a", "b"]).率).toBe(1);
    expect(算MQL合格率(m, ["x"])).toEqual({ 合格: 0, 已判: 0, 率: null });
  });
  it("没有起算时刻（开关没开过）= 不计", () => {
    expect(起算后的判定(行, null).size).toBe(0);
  });
});

describe("合成建档提示（弹层底部那句）", () => {
  const 暂不 = "已记在你名下，在潜客培育自己跟进；之后可以再分配";
  it("判不合格选终止且终止成功：只说终止，不带「已记在你名下」", () => {
    expect(合成建档提示({ 结论: 判不合格, 去向: "终止" }, null, 暂不)).toBe(市场终止成功提示);
    expect(合成建档提示({ 结论: 判不合格, 去向: "终止" }, null, undefined)).toBe(市场终止成功提示);
  });
  it("终止没成功：原提示 + 失败原因", () => {
    expect(合成建档提示({ 结论: 判不合格, 去向: "终止" }, "终止没成功", 暂不)).toBe(`${暂不}；终止没成功`);
  });
  it("转潜客培育 / 合格 / 没判：原样", () => {
    expect(合成建档提示({ 结论: 判不合格, 去向: "潜客培育" }, null, 暂不)).toBe(暂不);
    expect(合成建档提示({ 结论: 判合格 }, null, "已分给某人")).toBe("已分给某人");
    expect(合成建档提示(null, null, undefined)).toBeUndefined();
  });
});

describe("指定给自己（调用方折成暂不分配）没写下一步", () => {
  it("给了「指定给自己」= 换成自指话；写了下一步 = 记不合格·潜客培育；没给 = 原话", () => {
    const r = 认市场判定(true, null, { 分配方式: 3, 下一步已填: false, 指定给自己: true });
    expect(r).toEqual({ ok: false, error: 自指话 });
    expect(自指话).toMatch(/负责人是你自己，按暂不分配记（潜客培育）：请写下一步计划；要交给销售请把负责人换成一位销售/);
    expect(认市场判定(true, null, { 分配方式: 3, 下一步已填: true, 指定给自己: true })).toEqual({ ok: true, 判: { 结论: 判不合格, 去向: "潜客培育" } });
    const 原 = 认市场判定(true, null, { 分配方式: 3, 下一步已填: false });
    expect(原.ok).toBe(false);
    expect(原.ok ? "" : 原.error).not.toBe(自指话);
  });
});
