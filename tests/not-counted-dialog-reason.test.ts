/** 272-3：未计入弹窗 单条 / 多条都优先写条目自带的「原因话」，没有才用 无效原因话[原因]。服务端渲染成静态标记，antd 与 useSyncExternalStore 换成直通替身 */
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("react", async (原) => {
  const r = await 原<typeof import("react")>();
  return { ...r, useSyncExternalStore: (_订: unknown, 取: () => unknown) => 取() };
});
vi.mock("antd", () => ({
  Modal: ({ open, children }: { open: boolean; children: React.ReactNode }) => (open ? React.createElement("div", null, children) : null),
  Button: ({ children }: { children: React.ReactNode }) => React.createElement("button", null, children),
}));

import NotCountedDialog from "@/components/NotCountedDialog";
import { 记未计入条, 知道了 } from "@/lib/not-counted-dialog";
import { 无效原因话 } from "@/lib/enterprise/tri-state-quota";

afterEach(() => 知道了());
const 渲 = () => renderToStaticMarkup(React.createElement(NotCountedDialog));

describe("未计入弹窗：原因话", () => {
  it("单条：有 原因话 写它，不写通用的太短话", () => {
    记未计入条({ 原因: "太短", 原因话: "聊天原文不足 10 个字" });
    const 页 = 渲();
    expect(页).toContain("聊天原文不足 10 个字");
    expect(页).not.toContain(无效原因话["太短"]);
  });
  it("单条：没有 原因话 照旧写通用话", () => {
    记未计入条({ 原因: "太短" });
    expect(渲()).toContain(无效原因话["太短"]);
  });
  it("多条：每条各写各的（有 原因话 的写它，没有的写通用话）", () => {
    记未计入条({ 原因: "太短", 原因话: "聊天原文不足 10 个字", 名: "甲" });
    记未计入条({ 原因: "太短", 名: "乙" });
    const 页 = 渲();
    expect(页).toContain("下面 2 条");
    expect(页).toContain("聊天原文不足 10 个字");
    expect(页).toContain(无效原因话["太短"]);
  });
});

describe("未计入弹窗：AI 复核中（T-0532 审后修）", () => {
  it("软无效且 AI 已配置：说「已保存……AI 正在复核」，不说「不算有效沟通」", () => {
    记未计入条({ 原因: "凑字", AI复核中: true });
    const 页 = 渲();
    expect(页).toContain("AI 正在复核");
    expect(页).toContain("几秒后刷新看结果");
    expect(页).not.toContain("不算有效沟通");
  });
  it("没标 AI复核中：照旧", () => {
    记未计入条({ 原因: "凑字" });
    expect(渲()).toContain("不算有效沟通");
  });
});

