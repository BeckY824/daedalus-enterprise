import { describe, expect, it } from "vitest";
import { 订单时间, 渠道转化, 渠道分期数, 看板底数 } from "@/lib/review/metrics";
import type { 统计用项目 } from "@/packs/channels/lib/channel-stats";
import { 按签约日落, 算哪天 } from "@/lib/project/sign-date";
import { 认签约日期 } from "@/lib/project-core/sign-date";
import { 备注签订日期 } from "@/lib/report-query";
import { 数一数 } from "../scripts/sign-date-dry-run";

// 固定注入的时钟：不依赖真实今天
const 年 = 2003; // 年份由数字拼，不写死日历日期
const 现在 = new Date(`${年}-06-15T04:00:00+08:00`);
const 北京日 = (s: string) => new Date(`${s}T00:00:00+08:00`);

describe("签约日期 · 唯一出口（纯规则）", () => {
  // M-金额-10
  it("没填 = 第一次进订单那天；填了 = 签约日期", () => {
    const 进 = new Date(`${年}-05-31T23:00:00+08:00`);
    expect(算哪天(null, 进)).toBe(进);
    expect(算哪天(北京日(`${年}-06-02`), 进).getTime()).toBe(北京日(`${年}-06-02`).getTime());
  });
  it("留痕：没人填时 at 原样（上线当天数不变）；填了跨月日期 at 换成签约日期", () => {
    const l = { at: new Date(`${年}-05-31T10:00:00+08:00`), project: { signDate: null } };
    expect(按签约日落(l)).toBe(l);
    const 填 = 按签约日落({ at: l.at, project: { signDate: 北京日(`${年}-06-01`) } });
    expect(填.at.getTime()).toBe(北京日(`${年}-06-01`).getTime());
  });
  it("线索转商机那条不换：填了签约日期，走势图照它发生那天落", () => {
    const l = { at: new Date(`${年}-05-31T10:00:00+08:00`), fromPhase: "线索", project: { signDate: 北京日(`${年}-02-01`) } };
    expect(按签约日落(l).at).toBe(l.at);
    expect(按签约日落({ ...l, fromPhase: "商机" }).at.getTime()).toBe(北京日(`${年}-02-01`).getTime());
  });
  it("渠道订单时间：没填照旧，填了取签约日期", () => {
    const 进 = new Date(`${年}-05-31T10:00:00+08:00`);
    const 板 = { phase: "订单", createdAt: new Date(`${年}-05-01T00:00:00+08:00`), 节点们: [{ toPhase: "订单", at: 进 }] };
    expect(订单时间(板)?.getTime()).toBe(进.getTime());
    expect(订单时间({ ...板, signDate: 北京日(`${年}-06-03`) })?.getTime()).toBe(北京日(`${年}-06-03`).getTime());
  });
  it("填写校验：今天可以、未来不行、格式不对不行、空 = 清掉", () => {
    expect(认签约日期(`${年}-06-15`, 现在)).toEqual({ ok: true, 值: 北京日(`${年}-06-15`) });
    expect(认签约日期(`${年}-06-16`, 现在)).toMatchObject({ ok: false });
    expect(认签约日期(`${年}-02-30`, 现在)).toMatchObject({ ok: false });
    expect(认签约日期("6月1日", 现在)).toMatchObject({ ok: false });
    expect(认签约日期("", 现在)).toEqual({ ok: true, 值: null });
  });
  it("备注里认日期：不可能的日期、未来日期算认不出（注入时钟）", () => {
    expect(备注签订日期(`签订日期：${年}年13月1日`, 现在)).toBeNull();
    expect(备注签订日期(`签订日期：${年}-02-30`, 现在)).toBeNull();
    expect(备注签订日期(`签订日期：${年}-06-16`, 现在)).toBeNull();
    expect(备注签订日期(`签订日期：${年}-06-15`, 现在)).toBe(`${年}-06-15`);
    expect(备注签订日期(`签订日期:${年}/4/8`, 现在)).toBe(`${年}-04-08`);
  });
  it("空跑脚本：只数笔数（编造备注）", () => {
    expect(数一数([`签订日期：${年}-04-18`, `签订日期:${年}/4/8`, null, "没写", "签订日期：待定"], 现在)).toEqual({ 订单未填: 5, 认得出: 2, 认不出: 3 });
    expect(备注签订日期(`签订日期：${年}-04-18`, 现在)).toBe(`${年}-04-18`);
  });
});

describe("232 订单时间：没进过订单的不取签约日期", () => {
  it("商机阶段先填了签约日期、没有进订单留痕：不算进订单（null）", () => {
    const 板 = { phase: "商机", createdAt: new Date(`${年}-05-01T00:00:00+08:00`), signDate: 北京日(`${年}-06-03`), 节点们: [{ toPhase: "商机", at: new Date(`${年}-05-02T00:00:00+08:00`) }] };
    expect(订单时间(板)).toBeNull();
  });
  // T-0219 改口径：留存划转能把项目划出订单，成交额只数现在在订单的，订单时间、商机转订单跟它一致（原来「退回商机仍取签约日期」）
  it("有进订单留痕、后来退回商机：不算进订单（null）；现在在订单没留痕：取签约日期", () => {
    const 日 = 北京日(`${年}-06-03`);
    const 痕 = [{ toPhase: "订单", at: new Date(`${年}-05-02T00:00:00+08:00`) }];
    expect(订单时间({ phase: "商机", createdAt: 日, signDate: 日, 节点们: 痕 })).toBeNull();
    expect(订单时间({ phase: "商机", createdAt: 日, 节点们: 痕 })).toBeNull();
    expect(订单时间({ phase: "订单", createdAt: new Date(`${年}-05-01T00:00:00+08:00`), signDate: 日, 节点们: [] })?.getTime()).toBe(日.getTime());
  });
  it("渠道列表分档、看板、商机转订单：划出订单的不数订单也不数成交，仍算到过商机", () => {
    const 日 = 北京日(`${年}-06-03`);
    const 造 = (phase: string) => ({ channelId: "a", phase, result: null, amount: 100, currency: "CNY", createdAt: 日, 起步阶段: "线索", 到过阶段们: ["线索", "商机", "订单"], 节点们: [{ toPhase: "商机", at: 日 }, { toPhase: "订单", at: 日 }] }) as 统计用项目 & { createdAt: Date };
    const 们 = [造("订单"), 造("商机")];
    expect(渠道转化(们)).toMatchObject({ 线索转商机: { 分子: 2, 分母: 2 }, 商机转订单: { 分子: 1, 分母: 2 } });
    const 期 = 渠道分期数([{ id: "a", createdAt: 日, endDate: null }], 们, [], 现在)["本月"].a;
    expect(期).toMatchObject({ 关联商机: 2, 关联订单: 1, 累计成交: [{ 合计: 100 }] });
    expect(看板底数(["a"], 们 as never, [], 现在)["本月"].a).toMatchObject({ 商机: 2, 订单: 1, 成交: [{ 合计: 100 }] });
  });
});
