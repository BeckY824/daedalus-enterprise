/** 重要日子提醒的设置卡（T-0754）：改提前天数时先退格再输，存出去的是新输的；390 宽不横滚。数据编造 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { chromium, type Browser } from "playwright";
import { 打包, 开页 } from "./settings-ui-kit";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = await 打包(`
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import C from '@/app/(app)/settings/ImportantDaysCard';import {节日名们} from '@/lib/enterprise/important-days-words';
    const 项=(提前)=>({开:true,提前});
    const 设置={开:true,节假日:Object.fromEntries(节日名们.map((n)=>[n,项(3)])),生日:项(1),自定义:[{id:'d1',名:'周年庆',日:'2000-05-06',每年:true,...项(2)}]};
    window.__act=(n,x)=>{if(n==='读重要日子')return {ok:true,能改:true,设置,明年:2001,明年已公布:true};window.__存=x;return {ok:true};};
    window.__render=()=>createRoot(document.getElementById('root')).render(<App><C/></App>);
  `);
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("3 天退格再按 5，存出去是 5；清空后离开回到原来的 3", async () => {
  const { page } = await 开页(browser, 包, undefined);
  await page.setViewportSize({ width: 390, height: 844 });
  const 框 = page.getByLabel("国庆节提前几天");
  await 框.waitFor();
  await 框.press("ArrowRight");
  await 框.press("Backspace");
  expect(await 框.inputValue()).toBe("");
  await 框.press("Tab");
  await expect.poll(() => 框.inputValue()).toBe("3");
  await 框.press("ArrowRight");
  await 框.press("Backspace");
  await 框.press("5");
  await page.getByRole("button", { name: /保\s*存/ }).click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __存?: { 节假日: Record<string, { 提前: number }> } }).__存?.节假日["国庆节"].提前)).toBe(5);
  expect(await page.getByLabel("周年庆提前几天").count()).toBe(1); // 自定义日期的框念得出是哪一条
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
}, 60_000);
