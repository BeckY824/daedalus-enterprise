/**
 * 背调模式下背调价目还没取回来时按 Enter：以前 submit 里 `if (!调.背调能发) return` 静默吞掉（输入框不清、没确认卡）。
 * 现在价目没回来 = 排队（发送钮转圈、字留在框里），价目回来可用就照常发；回来是不可用才真的不发。
 */
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { 排队后要发的字, 背调发送去向 } from "@/lib/research/send-gate";
import { SendKey } from "@/app/(app)/dashboard/ComposerParts";

describe("背调发送去向", () => {
  it("价目还没回来（null）：排队等", () => {
    expect(背调发送去向(null)).toBe("等价目");
  });
  it("价目回来可用、次数够 / 不限：发", () => {
    expect(背调发送去向({ 可用: true, 扣次: 1, 还剩: 3, 模拟: false })).toBe("发");
    expect(背调发送去向({ 可用: true, 扣次: 1, 还剩: null, 模拟: true })).toBe("发");
  });
  it("价目回来次数不够 / 不可用：不发", () => {
    expect(背调发送去向({ 可用: true, 扣次: 2, 还剩: 1, 模拟: false })).toBe("不发");
    expect(背调发送去向({ 可用: false, 原因: "x" })).toBe("不发");
  });
});

describe("排队后价目回来", () => {
  const 价 = { 可用: true as const, 扣次: 1, 还剩: 3, 模拟: false };
  it("排队后改了字：发框里当前的字，不是排队时的字", () => {
    expect(排队后要发的字("改过的字", 价)).toBe("改过的字");
  });
  it("排队后清空输入框：不发", () => {
    expect(排队后要发的字("", 价)).toBeNull();
    expect(排队后要发的字("   ", 价)).toBeNull();
  });
  it("价目回来不可用：不发", () => {
    expect(排队后要发的字("字", { 可用: false, 原因: "x" })).toBeNull();
  });
});

describe("发送钮：价目取回中", () => {
  const 渲 = (等价目: boolean, canSend: boolean, 已排队 = false) =>
    renderToStaticMarkup(createElement(SendKey, { 在跑: false, onStop: () => {}, canSend, on发: () => {}, 等价目, 已排队 }));
  it("取回中：钮可点（不 disabled）、带 aria-busy 和转圈", () => {
    const h = 渲(true, true);
    expect(h).toContain('aria-busy="true"');
    expect(h).toContain("cli-send-wait");
    expect(h).not.toContain("disabled");
  });
  it("只有真排上队了，读屏才说「取回后自动发」", () => {
    expect(渲(true, true, false)).toContain("发送（背调价目取回中）");
    expect(渲(true, true, false)).not.toContain("取回后自动发");
    expect(渲(true, true, true)).toContain("取回后自动发");
  });
  it("没在取：照旧", () => {
    const h = 渲(false, true);
    expect(h).not.toContain("aria-busy");
  });
});

describe("Composer 接线（源码）", () => {
  const src = readFileSync("src/app/(app)/dashboard/Composer.tsx", "utf8");
  it("背调分支不再因价目没回来静默 return", () => {
    expect(src).not.toMatch(/if \(!调\.背调能发\) return;/);
    expect(src).toContain("背调发送去向");
    expect(src).toContain("排队后要发的字(q, 价目)");
    expect(src).not.toContain("待背调.current");
  });
});
