/**
 * 企业版产品名（CRM_PRODUCT_NAME，lib/enterprise/brand.ts，2026-10-27）。
 * 只有企业版部署认这个变量；别的版本设了也不换名（开关关闭照旧）。
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { 自定产品名 } from "@/lib/enterprise/brand";

// connection() 只能在请求里调；测试里换成空跑
vi.mock("next/server", () => ({ connection: async () => {} }));

afterEach(() => vi.unstubAllEnvs());

describe("自定产品名", () => {
  it("开关关闭：设了 CRM_PRODUCT_NAME 也不换名", () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    vi.stubEnv("CRM_PRODUCT_NAME", "某某 CRM");
    expect(自定产品名()).toBeNull();
  });

  it("企业版设了就用，去掉首尾空格", () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("CRM_PRODUCT_NAME", "  某某 CRM ");
    expect(自定产品名()).toBe("某某 CRM");
  });

  it("企业版没设或只有空格 → 用默认名", () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("CRM_PRODUCT_NAME", "");
    expect(自定产品名()).toBeNull();
    vi.stubEnv("CRM_PRODUCT_NAME", "   ");
    expect(自定产品名()).toBeNull();
  });

  it("太长截到 40 字，别把标签页和登录页撑坏", () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("CRM_PRODUCT_NAME", "名".repeat(60));
    expect(自定产品名()).toBe("名".repeat(40));
  });
});

describe("404 页标题", () => {
  // T-1110：企业版没设产品名不再露我们的品牌（和根布局、登录页一个取法），这里没有授权 → 只写 CRM
  it("企业版设了产品名 → 标题用它；没设 → CRM；开关关闭 → 默认名", async () => {
    const { generateMetadata } = await import("@/app/not-found");
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("CRM_PRODUCT_NAME", "某某 CRM");
    expect((await generateMetadata()).title).toBe("没有找到这个页面 · 某某 CRM");
    vi.stubEnv("CRM_PRODUCT_NAME", "");
    expect((await generateMetadata()).title).toBe("没有找到这个页面 · CRM");
    vi.stubEnv("CRM_ENTERPRISE", "");
    vi.stubEnv("CRM_PRODUCT_NAME", "某某 CRM");
    expect((await generateMetadata()).title).toBe("没有找到这个页面 · Daedalus CRM");
  });
});
