/**
 * T-0932 甲 10：按 ?tab= 进设置页（离开一会儿后退回来也是这样），稍后页面被带偏
 * （浏览器还原滚动、内容晚撑开），左目录高亮要跟着地址，不能停在前一栏；人自己滚了才跟着滚动走。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 页包: string;
beforeAll(async () => {
  页包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import V from '@/app/(app)/settings/SettingsView';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    window.__render=(p)=>createRoot(document.getElementById('root')).render(<App><V business={DEFAULT_BUSINESS} {...p}/></App>)
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const props = {
  users: [], me: { id: "u1", name: "周宁", email: "u1", role: "SALES", title: "" },
  isAdmin: false, 只读: false, 只个人: true, 身份: "成员", 企业版: true, 我的角色: ["sales_mgr"],
  logs: [], llm: { source: null, baseUrl: "", model: "", keyMasked: null, options: [] }, aiUsage: [], 机器: null,
};

it("进页后被带偏到前一栏：高亮仍是地址那一栏；人滚了再跟着走", async () => {
  const { page } = await 开页(browser, 页包, props, 1280, "?tab=appearance");
  try {
    await page.locator("#appearance").waitFor();
    // 每栏都撑高，够滚；等过头一秒的对齐
    await page.addStyleTag({ content: "[data-set-sec]{min-height:1200px}" });
    await page.waitForTimeout(1300);
    const 高亮 = () => page.locator('[role="tab"][aria-selected="true"]').innerText();
    const 原 = await 高亮();
    expect(原).toContain("外观");
    const 去前栏 = () => page.evaluate(() => document.getElementById("keymap")!.scrollIntoView({ block: "start", behavior: "instant" }));
    await 去前栏();
    await page.waitForTimeout(300);
    expect(await 高亮()).toContain("外观");
    await page.waitForTimeout(700);
    // 位置也拉回地址那一栏
    expect(await page.evaluate(() => Math.abs(document.getElementById("appearance")!.getBoundingClientRect().top))).toBeLessThan(200);
    await page.mouse.move(900, 400);
    await page.mouse.wheel(0, -1);
    await page.waitForTimeout(300);
    await 去前栏();
    await page.waitForTimeout(300);
    expect(await 高亮()).toContain("快捷键");
  } finally { await page.close(); }
}, 60_000);
