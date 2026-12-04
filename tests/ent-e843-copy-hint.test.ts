/**
 * E-843：客户页把同客户上一条一字不差的有效句再写一次——提交前状态条要和保存后固化（EntFollowJudgeNote）说同一句「和同客户上一条一字不差（复制），不算」。
 * 状态条 = 首条状态条 / FollowMeaningLine（带 复制），固化 = 首条状态of(重复上一条: true)；非复制不受影响
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import FollowMeaningLine, { 复制上一条of, 拦与状态同因 } from "@/components/FollowMeaningLine";
import { 默认占位词, 首条状态of } from "@/lib/enterprise/tri-state-quota";

const 判定 = { 拦: true, 占位词: 默认占位词, 敷衍词: ["好的", "收到"], 门槛: { 字: 10, 词: 5 } };
const 句 = "客户在忙回头联系下周再约时间";
const 画 = (p: Record<string, unknown>) => renderToStaticMarkup(createElement(FollowMeaningLine, { 判定, 类型: "PHONE", 说结果: true, ...p } as never));
const 固化 = 首条状态of(句, "PHONE", { 占位词: 默认占位词, 敷衍词: 判定.敷衍词, 门槛: 判定.门槛, 重复上一条: true });

describe("复制上一条 状态条与固化一致", () => {
  it("固化口径：复制不算，话是「和同客户上一条一字不差（复制），不算」", () => {
    expect(固化.算).toBe(false);
    expect(固化.话).toBe("和同客户上一条一字不差（复制），不算");
  });
  it("状态条带 复制：说出和固化逐字一样的一句，不再说算有效 ✓", () => {
    const h = 画({ 内容: 句, 复制: true });
    expect(h).toContain(固化.话);
    expect(h).not.toContain("算有效");
  });
  it("没带 复制（非复制）：照旧说算有效 ✓", () => {
    const h = 画({ 内容: 句 });
    expect(h).toContain("当前这条：算有效 ✓");
    expect(h).not.toContain("复制");
  });
  it("太短的句子不受复制影响：先按老原因说还差几个字", () => {
    expect(画({ 内容: "开店的事", 复制: true })).toContain("还差 6 个字");
  });
  it("复制上一条of：去首尾空白后一字不差且非空才算", () => {
    expect(复制上一条of(句, ` ${句}\n`)).toBe(true);
    expect(复制上一条of(句, 句 + "。")).toBe(false);
    expect(复制上一条of("", "")).toBe(false);
    expect(复制上一条of(句, null)).toBe(false);
  });
  it("拦与状态同因 带 复制 不改变一期拦的判断（复制放行能存、不拦）", () => {
    expect(拦与状态同因(句, "PHONE", 判定, undefined, undefined, true)).toBe(false);
    expect(拦与状态同因("开店的事", "PHONE", 判定, undefined, undefined, true)).toBe(true);
  });
});
