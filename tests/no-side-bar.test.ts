import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { 去注释, 源 } from "./css-read";

/**
 * 块、行、卡片左边缘不画竖条（用户 12-25）。要表达状态用圆点、字或浅底。
 * 例外只有：时间线 .rtalk-tl、拖动把手 *-resizer、拼接按钮中间的分隔线 .ant-space-compact、.pd-split-seg
 */
const 例外 = /\.rtalk-tl(?![\w-])|-resizer(?![\w-])|\.ant-space-compact|\.pd-split-seg/;

const 找 = (d: string, 尾: RegExp): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name);
  return e.isDirectory() ? (e.name === "generated" ? [] : 找(p, 尾)) : 尾.test(e.name) ? [p] : [];
});

/* 并排几格 / 几栏之间的 1px 分隔线，不是给某一块加的侧条；只放过 1px，加粗照拦。新增要在这里点名 */
const 分栏线 = /(\.rkpi-i|\.chan-dash-k|\.chan-dash-tier|\.rbk-cell|\.dock|\.btodo-card \+ \.btodo-card|\.btodo-col \+ \.btodo-col)$/;
const 是竖条 = (选择器: string, 体: string) => {
  const 粗 = String.raw`(?<![\d.])(${分栏线.test(选择器.trim()) ? "[2-9]" : "[1-9]"}|\d{2,})px`;
  const 声明 = 体.split(";").map((x) => [x.slice(0, x.indexOf(":")).trim(), x.slice(x.indexOf(":") + 1).trim()] as const);
  const 值 = (k: RegExp) => 声明.find(([p]) => k.test(p))?.[1];
  if (声明.some(([p, v]) =>
    (p === "box-shadow" && new RegExp(String.raw`inset\s+-?${粗}\s+0(px)?(?![\d.])(\s+0(px)?)?(?![\d.]|px)`).test(v))
    || (/^border-(left|inline-start)(-width)?$/.test(p) && new RegExp(粗).test(v))
    || /^border-(left|inline-start)-color$/.test(p)
    || (p === "border-width" && new RegExp(String.raw`^0\s+0\s+0\s+${粗}`).test(v)))) return true;
  /* 伪元素画的条：窄、贴着左边、上下拉开 */
  return /::?(before|after)/.test(选择器)
    && new RegExp(String.raw`^[1-6]px$`).test(值(/^width$/) ?? "")
    && /^0(px)?$/.test(值(/^(left|inset-inline-start)$/) ?? "")
    && ((值(/^top$/) !== undefined && 值(/^bottom$/) !== undefined) || 值(/^height$/) === "100%");
};

describe("左边缘不画竖条", () => {
  it("样式表里没有", () => {
    const 坏 = 找(源, /\.css$/).flatMap((f) => [...去注释(fs.readFileSync(f, "utf8")).matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .filter((m) => !例外.test(m[1]) && 是竖条(m[1], m[2]))
      .map((m) => `${path.relative(源, f)} ${m[1].trim()}`));
    expect(坏).toEqual([]);
  });
  it("内联样式里没有", () => {
    const 坏 = 找(源, /\.tsx?$/).flatMap((f) => 去注释(fs.readFileSync(f, "utf8")).split("\n")
      .map((l, i) => [l, `${path.relative(源, f)}:${i + 1}`] as const)
      .filter(([l]) => /\bborder(Left|InlineStart)(Color|Style)?\s*:|boxShadow\s*:.*inset\s+-?[1-9]px\s+0/.test(l))
      .map(([, 位]) => 位));
    expect(坏).toEqual([]);
  });
});
