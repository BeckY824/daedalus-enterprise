/**
 * 设置 →「授权信息」（2.2）：系统管理员目录里有、只读卡；其他身份没有；搜「授权」「席位」能搜到；390 / 768 / 1024 宽不横滚；
 * 拨钟到很远的将来，卡片内容不变。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";
import { 整理授权信息 } from "@/lib/license-view";
import { 北京日 } from "./helpers/beijing-date";
import fs from "node:fs";
import path from "node:path";

let browser: Browser, 页包: string;
beforeAll(async () => {
  页包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__render=(p)=>{createRoot(document.getElementById('root')).render(<App><V business={DEFAULT_BUSINESS} {...p}/></App>);};`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 到期时刻 = new Date(30 * 86_400_000).toISOString();
const 到期值 = 北京日(new Date(到期时刻));
const 视图 = (到期: string | null) => 整理授权信息({ 状态: "有效", 授权: { 版本: 1, 客户: "测试", 席位: 30, 到期, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间: new Date(0).toISOString() } }, 7);
const props = (身份: "系统管理员" | "只读管理员" | "成员", 授权信息: unknown, 角色: string[] = ["sales_mgr"]) => ({
  users: 身份 === "系统管理员" ? [{ id: "u1", name: "周宁", email: "u1", title: "", role: "SALES", active: true, customerCount: 0, oppCount: 0, followCount: 0, 业务角色: ["director"] }] : [],
  me: { id: "u1", name: "周宁", email: "u1", role: "SALES", title: "" },
  isAdmin: 身份 === "系统管理员", 只读: 身份 === "只读管理员", 只个人: 身份 !== "系统管理员", 身份, 企业版: true,
  我的角色: 身份 === "系统管理员" ? ["director"] : 角色,
  logs: [], llm: { source: null, baseUrl: "", model: "", keyMasked: null, options: [] }, aiUsage: [], 机器: null,
  授权信息,
});

it("系统管理员：有「授权信息」栏，内容齐；有效期原样；搜「授权」「席位」命中", async () => {
  const { page, errors } = await 开页(browser, 页包, props("系统管理员", 视图(到期时刻)), 1280, "?tab=license");
  try {
    await page.getByTestId("license-features").waitFor();
    // 一页连续下拉（包 5）：所有段摆在同一页，.set-body 不止一个，只取授权卡本身
    const 文 = await page.locator(".ant-card").filter({ has: page.getByTestId("license-features") }).innerText();
    expect(文).toContain("已用 7 / 上限 30");
    expect(文).toContain("授权有效期至");
    expect(文).toContain(到期值);
    expect(文).toContain("场景包");
    expect(await page.getByRole("tab", { name: /授权信息/ }).count()).toBe(1);
    // U-15⑥：段标题只在外层 h2 写一遍，授权卡上不再有同名卡头
    expect(await page.locator('[data-set-sec="license"]').getByText("授权信息", { exact: true }).count()).toBe(1);
    for (const 词 of ["授权", "席位"]) {
      await page.getByRole("searchbox", { name: "搜索设置" }).fill(词);
      expect(await page.locator(".set-nav").innerText()).toContain("授权信息");
    }
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("只读管理员：有「授权信息」栏，内容与系统管理员一样", async () => {
  const 取 = async (身份: "系统管理员" | "只读管理员") => {
    const { page, errors } = await 开页(browser, 页包, props(身份, 视图(到期时刻), ["director"]), 1280, "?tab=license");
    try {
      await page.getByTestId("license-features").waitFor();
      expect(await page.getByRole("tab", { name: /授权信息/ }).count()).toBe(1);
      expect(errors).toEqual([]);
      // 只比授权卡本身：只读管理员正文顶上另有「你是只读管理员」提示条，不属于卡片
      return await page.locator(".set-license").locator("xpath=ancestor::*[contains(@class,'ant-card')][1]").innerText();
    } finally { await page.close(); }
  };
  const 只读文 = await 取("只读管理员");
  expect(只读文).toContain("已用 7 / 上限 30");
  expect(只读文).toContain(到期值);
  expect(只读文).toBe(await 取("系统管理员"));
});

it("服务端条件：只读管理员给授权信息，其余身份（销售、销售管理、市场管理、条线总管理）不给", () => {
  const 源 = fs.readFileSync(path.resolve(__dirname, "..", "src/app/(app)/settings/SettingsBody.tsx"), "utf8");
  expect(源).toContain('授权信息={org && (可看 || 范围.身份 === "只读管理员") ?');
  expect(源).not.toMatch(/授权信息=\{[^\n]*只个人/);
});

it("销售管理、条线总管理：目录里没有「授权信息」，?tab=license 落回个人资料", async () => {
  for (const 角色 of [["sales_mgr"], ["line_director"]]) {
    const { page } = await 开页(browser, 页包, props("成员", null, 角色), 1280, "?tab=license");
    try {
      await page.getByRole("tab", { name: /个人资料/ }).waitFor();
      expect(await page.getByRole("tab", { name: /授权信息/ }).count(), 角色.join()).toBe(0);
    } finally { await page.close(); }
  }
});

it("其他身份：目录里没有「授权信息」", async () => {
  const { page } = await 开页(browser, 页包, props("成员", null), 1280, "?tab=license");
  try {
    await page.getByRole("tab", { name: /个人资料/ }).waitFor();
    expect(await page.getByRole("tab", { name: /授权信息/ }).count()).toBe(0);
  } finally { await page.close(); }
});

it("390 / 768 / 1024 宽不横滚；超长到期值也不撑出", async () => {
  for (const 宽 of [390, 768, 1024]) {
    const { page } = await 开页(browser, 页包, props("系统管理员", { ...视图(到期时刻), 有效期至: "x".repeat(120) }), 宽, "?tab=license");
    try {
      await page.getByTestId("license-features").waitFor();
      // 目录条（.set-nav）在 390 宽自带 3px 的既有伸出，不是本卡造成的：只量正文区和卡片
      const 横滚 = await page.evaluate(() => { const b = document.querySelector(".set-body") as HTMLElement; return b.scrollWidth - b.clientWidth; });
      expect(横滚, `宽 ${宽}`).toBeLessThanOrEqual(0);
      const 卡溢 = await page.evaluate(() => { const c = document.querySelector(".set-license")!.closest(".ant-card") as HTMLElement; return c.getBoundingClientRect().right - window.innerWidth; });
      expect(卡溢, `宽 ${宽}`).toBeLessThanOrEqual(1);
    } finally { await page.close(); }
  }
});

it("卡片不带到期提醒：过期的值也只原样显示，不出倒计时 / 提醒字样（拨钟的守卫在 license-view.test.ts）", async () => {
  const { page } = await 开页(browser, 页包, props("系统管理员", 视图(到期时刻)), 1280, "?tab=license");
  try {
    await page.getByTestId("license-features").waitFor();
    // 一页连续下拉（包 5）：所有段摆在同一页，.set-body 不止一个，只取授权卡本身
    const 文 = await page.locator(".ant-card").filter({ has: page.getByTestId("license-features") }).innerText();
    expect(文).toContain(到期值);
    expect(文).not.toMatch(/过期|到期提醒|剩余|天后|续约/);
  } finally { await page.close(); }
});
