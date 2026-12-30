/**
 * T-1110 补两处旧字：企业版没设产品名时标签标题不写旧品牌；项目金额卡兜底算式跟着费用开关走。
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";

let 客户名 = "";
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/license", () => ({ 读授权: () => (客户名 ? { 状态: "有效", 授权: { 客户: 客户名 } } : { 状态: "缺失", 原因: "无" }) }));
vi.mock("@/app/(app)/projects/[id]/ProjectInlineField", () => ({ default: () => null }));
vi.mock("@/app/(app)/projects/[id]/ProjectSignDateRow", () => ({ default: () => null }));
vi.mock("@/packs/finance/ui/projects/id/ProjectFeeRows", () => ({ FeeRows: () => null, 币种不同提示: () => null }));

import { readFileSync } from "node:fs";
import { generateMetadata } from "@/app/layout";
import { generateMetadata as 找不到页标题 } from "@/app/not-found";
import { 钱组行, type 金额格上下文 } from "@/packs/finance/ui/projects/id/ProjectAmountCard";

afterEach(() => { vi.unstubAllEnvs(); 客户名 = ""; });

describe("根布局标签标题", () => {
  it("企业版：产品名优先，其次授权公司名，都没有也不露旧品牌", () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("CRM_PRODUCT_NAME", "");
    expect(generateMetadata().title).toBe("CRM");
    客户名 = "测试公司";
    expect(generateMetadata().title).toBe("测试公司");
    vi.stubEnv("CRM_PRODUCT_NAME", "测试产品");
    expect(generateMetadata().title).toBe("测试产品");
  });
  it("非企业版一字不变", () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    vi.stubEnv("CRM_PRODUCT_NAME", "测试产品");
    客户名 = "测试公司";
    expect(generateMetadata().title).toBe("Daedalus CRM");
  });
});

describe("404 页和应用壳的标题跟根布局同一个取法", () => {
  it("404：企业版没设产品名用授权公司名，都没有只写 CRM", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("CRM_PRODUCT_NAME", "");
    expect((await 找不到页标题()).title).toBe("没有找到这个页面 · CRM");
    客户名 = "测试公司";
    expect((await 找不到页标题()).title).toBe("没有找到这个页面 · 测试公司");
  });
  it("应用壳的 产品名 走 标题产品名()（客户端拿它拼「页名 · 产品名」）", () => {
    expect(readFileSync("src/app/(app)/layout.tsx", "utf8")).toContain("产品名={标题产品名() ?? undefined}");
  });
});

describe("金额卡兜底算式", () => {
  const 画 = (费用显?: { 居间费: boolean; 其他费用: boolean }) => {
    const c = {
      p: { id: "p1", 企业版: true, 费用显, 成交钱: { depositAmount: null, contractAmount: 100, contractCurrency: "CNY", brokerFee: null, otherFee: null, 关着可开票: { 值: 100, 币种: "CNY" } } },
      资料行: () => ({ className: "r" }), 键: { className: "k" }, 字段能改: () => false, 待填: () => null, 折钱: false, 钱展开: false,
    } as unknown as 金额格上下文;
    return renderToStaticMarkup(createElement(Fragment, null, 钱组行(c)));
  };
  it("其他费用关着：算式不写它", () => {
    const html = 画({ 居间费: true, 其他费用: false });
    expect(html).toContain('data-tip="合同金额 − 居间费"');
  });
  it("没给开关：和原来一样", () => {
    expect(画()).toContain('data-tip="合同金额 − 居间费 − 其他费用"');
  });
});

it("首页欢迎语和开始卡也走同一个取名：企业版没设产品名时不露旧品牌", async () => {
  const 首页 = (await import("node:fs")).readFileSync("src/app/(app)/dashboard/page.tsx", "utf8");
  expect(首页.match(/产品名=\{[^}]*\}/g)).toEqual(Array(3).fill("产品名={标题产品名() ?? undefined}"));
});
