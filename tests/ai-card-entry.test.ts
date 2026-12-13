/**
 * 1213A 复盘卡 / 战前速览接界面入口：入口显不显示（和服务端动作放行同一判断）、资料不够认法、失败话不露英文内部码。
 * 纯函数，不连库。
 */
import { describe, it, expect } from "vitest";
import { 算AI卡入口, 是资料不够, 是生成中, 在生成中话, 每人每日次数, 次数用完话, 友好错误话, 资料不够话, AI卡说明, 默认失败话 } from "@/lib/ai-card-entry";

const 基 = { 企业: true, 复盘开: true, 速览开: true, 创建只读: false, 速览可看: true, 露沟通: true, 已结束: false, 切换视图中: false };

describe("算AI卡入口", () => {
  it("进行中的项目只给战前速览，不给复盘卡", () => {
    expect(算AI卡入口({ ...基, 已结束: false })).toEqual({ 复盘: false, 速览: true });
  });
  it("已结束的项目只给复盘卡，不给战前速览", () => {
    expect(算AI卡入口({ ...基, 已结束: true })).toEqual({ 复盘: true, 速览: false });
  });
  it("开关没开的不出入口（各管各的）", () => {
    expect(算AI卡入口({ ...基, 已结束: true, 复盘开: false })).toEqual({ 复盘: false, 速览: false });
    expect(算AI卡入口({ ...基, 速览开: false })).toEqual({ 复盘: false, 速览: false });
  });
  it("不是企业版、创建人只读、切换视图中：两个都不出", () => {
    for (const 改 of [{ 企业: false }, { 创建只读: true }, { 切换视图中: true }]) {
      expect(算AI卡入口({ ...基, ...改 })).toEqual({ 复盘: false, 速览: false });
      expect(算AI卡入口({ ...基, ...改, 已结束: true })).toEqual({ 复盘: false, 速览: false });
    }
  });
  it("客户资料看不到（速览可看 = false）：速览不出；沟通不露：复盘不出", () => {
    expect(算AI卡入口({ ...基, 速览可看: false })).toEqual({ 复盘: false, 速览: false });
    expect(算AI卡入口({ ...基, 已结束: true, 露沟通: false })).toEqual({ 复盘: false, 速览: false });
  });
});

describe("资料不够 / 失败话", () => {
  it("认得服务端回的「资料不够」那两句，别的错不算", () => {
    expect(是资料不够("复盘", 资料不够话.复盘)).toBe(true);
    expect(是资料不够("速览", 资料不够话.速览)).toBe(true);
    expect(是资料不够("复盘", 资料不够话.速览)).toBe(false);
    expect(是资料不够("速览", "战前速览生成失败（AI 返回的格式不对），请稍后重试")).toBe(false);
  });
  it("失败话保留中文原句；英文 / 空 / 内部码换成统一一句", () => {
    expect(友好错误话("AI 这次没有给出可用的复盘，请稍后重试")).toBe("AI 这次没有给出可用的复盘，请稍后重试");
    for (const 坏 of ["", "   ", "Error: ECONNRESET", "fetch failed", "LLM_TIMEOUT_60000", undefined, null]) {
      expect(友好错误话(坏 as never)).toBe(默认失败话);
    }
  });
  it("页面写清「AI 生成，仅供参考」", () => {
    expect(AI卡说明).toContain("AI 生成，仅供参考");
  });
});

describe("1213A 审后修：生成中、失败话不带模型名、次数常量", () => {
  it("「正在生成中」两句都认得，别的失败不算", () => {
    expect(是生成中(在生成中话.复盘)).toBe(true);
    expect(是生成中(在生成中话.速览)).toBe(true);
    expect(是生成中("AI 这次没有生成成功，请稍后重试")).toBe(false);
  });
  it("失败话夹着模型名的换成统一一句；不夹的原样", () => {
    for (const 名 of ["deepseek-v3 返回超时，请稍后重试", "调用 GPT-4o 失败，请重试", "Claude 服务繁忙，请稍后", "通义 qwen-max 出错了"]) expect(友好错误话(名)).toBe(默认失败话);
    expect(友好错误话("AI 调用超时，请稍后重试")).toBe("AI 调用超时，请稍后重试");
  });
  it("每人每日合计 20 次，用完话固定", () => {
    expect(每人每日次数).toBe(20);
    expect(次数用完话).toBe("今天的次数用完了，明天再试");
  });
});
