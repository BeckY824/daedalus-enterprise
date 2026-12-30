/**
 * 组织内教练预览（6.3，E-1107 第 10 题选 A）：只有样子。
 *   1. 开关：CRM_COACH_PREVIEW=1 且企业版开着才开；默认关
 *   2. 页面源码：只读示例数据，不碰库、不碰服务端动作、不进 AI
 *   3. 示例数据：五项能力 5 个维度（名称 E-1197 已定，权重占位）、权重加起来 100；不放电话号码
 *   4. 视图：四块页签齐、示例标注在、点页签切块
 */
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToString } from "react-dom/server";
import { 教练预览开着, 教练块们, 能力维度们, 能力权重, 示例下属们, 示例录音们, 示例话术们 } from "@/packs/coach/lib/coach-preview";
import { 默认公司权重 } from "@/packs/coach/lib/skill-score-rules";
import CoachPreviewView from "@/packs/coach/ui/coach-preview/CoachPreviewView";

const 旧 = { e: process.env.CRM_ENTERPRISE, p: process.env.CRM_COACH_PREVIEW };
afterEach(() => {
  for (const [k, v] of [["CRM_ENTERPRISE", 旧.e], ["CRM_COACH_PREVIEW", 旧.p]] as const) {
    if (v === undefined) delete process.env[k]; else process.env[k] = v;
  }
});
const 读 = (p: string) => fs.readFileSync(path.resolve(__dirname, "..", p), "utf8");

describe("开关", () => {
  it("默认关；只开企业版不够；两个都开才开", () => {
    delete process.env.CRM_ENTERPRISE; delete process.env.CRM_COACH_PREVIEW;
    expect(教练预览开着()).toBe(false);
    process.env.CRM_ENTERPRISE = "1";
    expect(教练预览开着()).toBe(false);
    process.env.CRM_COACH_PREVIEW = "0";
    expect(教练预览开着()).toBe(false);
    process.env.CRM_COACH_PREVIEW = "1";
    expect(教练预览开着()).toBe(true);
  });
  it("只开预览、没开企业版也不开", () => {
    delete process.env.CRM_ENTERPRISE; process.env.CRM_COACH_PREVIEW = "1";
    expect(教练预览开着()).toBe(false);
  });
  it("页面先过开关再出内容（关着 404）", () => {
    const s = 读("src/app/(app)/coach-preview/page.tsx");
    expect(s).toMatch(/if \(!教练预览开着\(\)\) notFound\(\)/);
  });
});

describe("不写数据", () => {
  it("预览页和数据文件不 import 库、服务端动作、AI", () => {
    for (const f of ["src/app/(app)/coach-preview/page.tsx", "src/packs/coach/ui/coach-preview/CoachPreviewView.tsx", "src/packs/coach/lib/coach-preview.ts"]) {
      const s = 读(f);
      expect(s, f).not.toMatch(/from "@\/lib\/(db|prisma)|prisma|"use server"|from "[^"]*actions"|fetch\(|\bllm\b|from "@\/lib\/ai/i);
    }
  });
  it("不建表：schema 里没有教练预览的模型", () => {
    expect(读("prisma/schema.prisma")).not.toMatch(/model\s+\w*(CoachPreview|教练预览)/i);
  });
});

describe("示例数据", () => {
  it("四块、五个占位维度、权重合计 100", () => {
    expect(教练块们.map((b) => b.键)).toEqual(["bench", "rec", "lib", "matrix"]);
    expect(能力维度们).toHaveLength(5);
    expect(能力权重 * 能力维度们.length).toBe(100);
    for (const u of 示例下属们) expect(u.分).toHaveLength(5);
  });
  it("五项能力名称照 Even 定的（E-1197），权重占位 = 默认公司权重，矩阵页签不再写「等业务定」", () => {
    expect([...能力维度们]).toEqual(["认知力", "专业力", "关系力", "谈判力", "执行力"]);
    expect(能力权重).toBe(默认公司权重().cognition);
    expect(读("src/packs/coach/ui/coach-preview/CoachPreviewView.tsx")).not.toContain("等业务定");
    expect(读("src/packs/coach/ui/coach-preview/CoachPreviewView.tsx")).toContain("后台可配");
  });
  it("没有手机号形状的数字串", () => {
    const 全 = JSON.stringify([示例下属们, 示例录音们, 示例话术们]);
    expect(全).not.toMatch(/\d{7,}/);
  });
});

describe("视图", () => {
  it("首屏是主管工作台，四个页签、示例标注都在", () => {
    const html = renderToString(h(CoachPreviewView));
    for (const b of 教练块们) expect(html).toContain(b.名);
    expect(html).toContain("不连真数据");
    expect(html).toContain("示例销售甲");
    expect(html).toContain("复制我的选择");
  });
  it("样式文件不写 !important、不写死色值", () => {
    const css = 读("src/packs/coach/ui/coach-preview/coach-preview.css");
    expect(css).not.toMatch(/!important|#[0-9a-fA-F]{3,6}\b/);
  });
});
