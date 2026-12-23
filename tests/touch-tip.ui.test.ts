/**
 * T-0020：手机上点一下出的提示会自己收起（原来一直盖着下面的内容，滚动也不收）。
 *   触屏：点一下出，3 秒自己收，所在的框或整页滚动也收；收完再点还出；带动作的按钮仍是点一下就触发
 *   带点击的说明不自己收
 *   电脑悬停、键盘焦点：停着不自己收
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {Tooltip,Button} from 'antd';import AntdConfig from '@/components/AntdConfig';import {InfoTip} from '@/components/SchemeC';
    window.n=0;window.row=0;
    createRoot(document.getElementById('root')).render(<AntdConfig><div style={{padding:'80px 24px',height:2000}}>
      <Tooltip title="提示甲"><Button id="a" onClick={()=>window.n++}>动作</Button></Tooltip>
      <div style={{marginTop:80}}><Tooltip title="提示乙" trigger={["hover","focus"]}><button type="button" id="f">焦点</button></Tooltip></div>
      <div onClick={()=>window.row++}><InfoTip text="提示丙" testid="c" /></div>
      <div id="own" style={{height:80,overflow:'auto',marginTop:80}}><div style={{height:300,paddingTop:30}}><Tooltip title="提示丁"><button type="button" id="r">框里</button></Tooltip></div></div>
      <div id="other" style={{height:60,overflow:'auto'}}><div style={{height:300}}>无关</div></div>
    </div></AntdConfig>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开页(手机: boolean): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 手机 ? 390 : 1366, height: 700 }, ...(手机 ? { isMobile: true, hasTouch: true } : {}) });
  page.setDefaultTimeout(5000);
  await page.setContent(`<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><div id='root'></div>`);
  await page.addScriptTag({ content: 包 });
  await page.locator("#a").waitFor();
  return page;
}
const 开着 = (page: Page, 字 = "提示甲") => page.locator(".ant-tooltip:not(.ant-tooltip-hidden)", { hasText: 字 }).isVisible();
const 出 = (page: Page, 字?: string) => expect.poll(() => 开着(page, 字)).toBe(true);
const 收 = (page: Page, timeout: number, 字?: string) => expect.poll(() => 开着(page, 字), { timeout }).toBe(false);

it("触屏：点一下就触发动作并出提示，3 秒自己收，再点还出", async () => {
  const page = await 开页(true);
  try {
    await page.locator("#a").tap();
    await 出(page);
    expect(await page.evaluate(() => (window as unknown as { n: number }).n)).toBe(1);
    await page.waitForTimeout(1500);
    expect(await 开着(page)).toBe(true);
    await 收(page, 3000);
    await page.locator("#a").tap();
    await 出(page);
    await 收(page, 4500);
    // ⓘ 说明是人主动点开的：点一下就出，不自己收
    await page.getByTestId("c").tap();
    await 出(page, "提示丙");
    await page.waitForTimeout(3500);
    expect(await 开着(page, "提示丙")).toBe(true);
  } finally { await page.close(); }
}, 30_000);

it("触屏：一滚动就收", async () => {
  const page = await 开页(true);
  try {
    await page.locator("#a").tap();
    await 出(page);
    await page.evaluate(() => window.scrollBy(0, 40));
    await 收(page, 1000);
  } finally { await page.close(); }
}, 20_000);

it("触屏：无关小框滚动不收，所在的框滚动会收", async () => {
  const page = await 开页(true);
  try {
    await page.locator("#r").tap();
    await 出(page, "提示丁");
    await page.locator("#other").evaluate((el) => { el.scrollTop = 40; });
    await page.waitForTimeout(800);
    expect(await 开着(page, "提示丁")).toBe(true);
    await page.locator("#own").evaluate((el) => { el.scrollTop = 10; });
    await 收(page, 1000, "提示丁");
  } finally { await page.close(); }
}, 20_000);

it("触屏 ⓘ：点一下出，再点收，再点又出，点别处收；行上的点击照旧冒上去", async () => {
  const page = await 开页(true);
  try {
    const c = page.getByTestId("c");
    await c.tap();
    await page.waitForTimeout(600);
    expect(await 开着(page, "提示丙")).toBe(true);
    await c.tap();
    await page.waitForTimeout(600);
    expect(await 开着(page, "提示丙")).toBe(false);
    await c.tap();
    await page.waitForTimeout(600);
    expect(await 开着(page, "提示丙")).toBe(true);
    await page.touchscreen.tap(370, 650);
    await 收(page, 2000, "提示丙");
    await c.tap();
    await 出(page, "提示丙");
    expect(await page.evaluate(() => (window as unknown as { row: number }).row)).toBe(4);
    expect(await c.getAttribute("aria-label")).toBe("说明：提示丙");
  } finally { await page.close(); }
}, 20_000);

it("电脑 ⓘ：悬停出、点一下不收、移开收；Tab 到就出、离开收、Esc 收", async () => {
  const page = await 开页(false);
  try {
    const c = page.getByTestId("c");
    await c.hover();
    await 出(page, "提示丙");
    await c.click();
    await page.waitForTimeout(600);
    expect(await 开着(page, "提示丙")).toBe(true);
    await page.mouse.move(1300, 650);
    await page.mouse.click(1300, 650);
    await 收(page, 2000, "提示丙");
    await page.locator("#f").focus();
    await page.keyboard.press("Tab");
    await 出(page, "提示丙");
    await page.keyboard.press("Escape");
    await 收(page, 2000, "提示丙");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Tab");
    await 出(page, "提示丙");
    await page.keyboard.press("Tab");
    await 收(page, 2000, "提示丙");
  } finally { await page.close(); }
}, 20_000);

it("电脑悬停、键盘焦点：停着不自己收", async () => {
  const page = await 开页(false);
  try {
    await page.locator("#a").hover();
    await 出(page);
    await page.waitForTimeout(3500);
    await page.evaluate(() => window.scrollBy(0, 40));
    expect(await 开着(page)).toBe(true);
    await page.mouse.move(5, 650);
    await 收(page, 2000);
    await page.locator("#a").focus();
    await page.keyboard.press("Tab");
    await 出(page, "提示乙");
    await page.waitForTimeout(3500);
    expect(await 开着(page, "提示乙")).toBe(true);
  } finally { await page.close(); }
}, 20_000);
