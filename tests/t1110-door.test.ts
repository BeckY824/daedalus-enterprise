/**
 * 企业版门口（登录、忘记密码、演示选人）：不出现旧品牌，不说「开发信」「部署」。非企业版照旧。
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("@/app/login/actions", () => ({ login: async () => ({ ok: false, error: "x" }) }));
vi.mock("@/app/login/demo-actions", () => ({ 演示登录: async () => ({ ok: false, error: "x" }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, refresh: () => {} }) }));
vi.mock("next/server", () => ({ connection: async () => {} }));
let 客户名 = "";
vi.mock("@/lib/license", () => ({ 读授权: () => (客户名 ? { 状态: "有效", 授权: { 客户: 客户名 } } : { 状态: "缺失", 原因: "无" }) }));

import LoginForm from "@/app/login/LoginForm";
import DemoLogin from "@/app/login/DemoLogin";
import ForgotPage from "@/app/forgot/page";
import { 企业版门口 } from "@/lib/enterprise/brand";

afterEach(() => { vi.unstubAllEnvs(); 客户名 = ""; });

const 不许 = /Daedalus|开发信|部署/;
const 文字 = (html: string) => html.replace(/<[^>]+>/g, " ") + (html.match(/aria-label="[^"]*"/g) ?? []).join(" ");

describe("企业版门口", () => {
  it("登录（没配飞书）：不说部署", () => {
    const html = renderToStaticMarkup(createElement(LoginForm, { 可找回密码: false, 用邮箱: false, 居中: true }));
    expect(文字(html)).not.toMatch(不许);
  });

  it("忘记密码：单卡、人话", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("MULTI_TENANT", "");
    const html = renderToStaticMarkup(await ForgotPage());
    expect(文字(html)).not.toMatch(不许);
    expect(html).toContain("忘了密码，请系统管理员重置。");
    expect(html).toContain("auth-solo");
    expect(html).toContain('href="/login"');
  });

  it("演示选人：企业版没有左栏", () => {
    const html = renderToStaticMarkup(createElement(DemoLogin, { 名单: [], 居中: true }));
    expect(html).not.toContain("auth-side");
    expect(文字(html)).not.toMatch(/Daedalus|开发信/);
  });

  it("名字：部署设的产品名优先，其次授权里的公司名，都没有就不写", () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("CRM_PRODUCT_NAME", "");
    expect(企业版门口()).toEqual({ 名: null });
    客户名 = "测试公司";
    expect(企业版门口()).toEqual({ 名: "测试公司" });
    vi.stubEnv("CRM_PRODUCT_NAME", "测试产品");
    expect(企业版门口()).toEqual({ 名: "测试产品" });
  });

  it("非企业版照旧：左栏还在", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    vi.stubEnv("MULTI_TENANT", "");
    expect(企业版门口()).toBeNull();
    const html = renderToStaticMarkup(await ForgotPage());
    expect(html).toContain("auth-side");
    expect(html).toContain("开发信");
  });
});
