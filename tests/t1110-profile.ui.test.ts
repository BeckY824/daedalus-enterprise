/** 个人资料：导入占位邮箱只显示登录名；系统管理员自己不写「联系系统管理员」 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import P, {系统管理员提供} from '@/app/(app)/settings/ProfileTab';
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><系统管理员提供 值={p.管}><P {...p}/></系统管理员提供></App>);`);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("占位邮箱不露出，系统管理员不写联系谁", async () => {
  const { page, errors } = await 开页(browser, 包, { 管: true, me: { name: "周宁", title: "销售", email: "zhouning@import.invalid" } });
  try {
    await page.getByTestId("profile-title").waitFor();
    expect(await page.locator("body").innerText()).not.toContain("import.invalid");
    expect(await page.locator("[data-set-id='profile.login']").inputValue()).toBe("zhouning");
    expect(await page.getByText("如需修改请联系系统管理员").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
