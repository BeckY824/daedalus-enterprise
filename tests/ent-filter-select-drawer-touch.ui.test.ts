/** 手机「筛选」抽屉里带搜索框的长下拉：触屏点第一下就要弹出并留着（抽屉的焦点锁不能把它关掉）。 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider,Drawer} from 'antd';
    import FilterSelect from '@/components/FilterSelect';
    import FilterSheet from '@/components/kit/FilterSheet';
    const 项=Array.from({length:30},(_,i)=>({value:'u'+i,label:'负责人'+i}));
    const 框=<FilterSelect placeholder="全部负责人" showSearch options={项} style={{width:'100%'}}/>;
    createRoot(document.getElementById('root')).render(<ConfigProvider><App>{location.hash==='#lock'?<Drawer open placement="bottom" title="筛选">{框}</Drawer>:<FilterSheet 个数={0}>{框}</FilterSheet>}</App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 进(page: Page, 锚: string) {
  await page.route("http://fs.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root'></div>" }));
  await page.goto(`http://fs.test/${锚}`);
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 包 });
}

it("390 触屏：抽屉里第一下点开长下拉就弹出并留着；Esc、点外面只收下拉", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  try {
    await 进(page, "");
    await page.getByRole("button", { name: "筛选" }).tap();
    const 框 = page.locator(".ant-drawer .ant-select");
    await 框.waitFor();
    await page.waitForTimeout(500);
    await 框.tap();
    await page.waitForTimeout(800);
    const 开着 = await 框.evaluate((e) => e.className.includes("ant-select-open"));
    expect(开着).toBe(true);
    expect(await page.getByRole("option").first().isVisible()).toBe(true);
    const 收了 = () => 框.evaluate((e) => !e.className.includes("ant-select-open"));
    await page.keyboard.press("Escape");
    await expect.poll(收了).toBe(true);
    expect(await page.locator(".ant-drawer-open").count()).toBe(1);
    await page.waitForTimeout(600);
    await 框.tap();
    await page.waitForTimeout(800);
    expect(await 收了()).toBe(false);
    // 长下拉往上弹会盖住标题：点标题栏左边沿露着的空白处（下拉和关闭钮都不在那）
    await page.locator(".ant-drawer-header").tap({ position: { x: 6, y: 10 } });
    await expect.poll(收了).toBe(true);
    expect(await page.locator(".ant-drawer-open").count()).toBe(1);
  } finally { await ctx.close(); }
}, 30_000);

it("对照：抽屉锁着焦点时第一下点不开（这就是要关掉焦点锁的原因）", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const page = await ctx.newPage(); page.setDefaultTimeout(5000);
  try {
    await 进(page, "#lock");
    const 框 = page.locator(".ant-drawer .ant-select");
    await 框.waitFor();
    await page.waitForTimeout(500);
    await 框.tap();
    await page.waitForTimeout(800);
    expect(await 框.evaluate((e) => e.className.includes("ant-select-open"))).toBe(false);
  } finally { await ctx.close(); }
}, 30_000);

it("抽屉里焦点走不到背后：关闭钮往回走到最后一个控件，再往后走回关闭钮", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }); page.setDefaultTimeout(5000);
  try {
    await 进(page, "");
    await page.getByRole("button", { name: "筛选" }).click();
    const 关 = page.locator(".filter-sheet .ant-drawer-close");
    await 关.waitFor();
    await page.waitForTimeout(500);
    const 在下拉 = () => page.evaluate(() => !!document.activeElement?.closest(".filter-sheet-body .ant-select"));
    await 关.focus();
    await page.keyboard.press("Shift+Tab");
    expect(await 在下拉()).toBe(true);
    await page.keyboard.press("Tab");
    expect(await 关.evaluate((e) => e === document.activeElement)).toBe(true);
  } finally { await page.close(); }
}, 30_000);
