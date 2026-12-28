/**
 * T-0342：手机上点被截断的名字出全文，点别处、滚动收起；没截断的不出；链接照旧跳转、可点的行不被抢。
 * 真 TruncTip + 全局样式，390 宽触屏。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "touch-trunc", setup(b) {
  b.onResolve({ filter: /^next\/navigation$/ }, a => ({ path: a.path, namespace: "fixture" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const usePathname=()=>'/c';", loader: "js" }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import TruncTip from '@/components/TruncTip';
    const 截 = {width: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 40};
    const 长 = '一段很长很长很长很长很长很长很长很长很长很长很长很长很长很长的客户名称';
    createRoot(document.getElementById('root')).render(<div style={{padding: 20}}><TruncTip/>
      <div id='长' style={{...截, marginLeft: 220}}>{长}</div>
      <div id='短' style={截}>短名</div>
      <a href='#去了' style={{display: 'block'}}><div id='链' style={截}>{长}</div></a>
      <div style={{cursor: 'pointer'}} onClick={() => { window.__行 = true; }}><div id='行' style={截}>{长}</div></div>
      <div id='别处' style={{marginTop: 40, height: 40}}>别处</div>
      <div style={{height: 1500}}/>
    </div>);`, resolveDir: process.cwd(), loader: "jsx" },
    bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(跑: (page: Page) => Promise<void>) {
  const context = await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });
  const page = await context.newPage(); page.setDefaultTimeout(5000);
  try {
    await page.route("http://touch-trunc.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}</style><div id='root'></div>" }));
    await page.goto("http://touch-trunc.test/");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    await page.locator("#长").waitFor();
    await 跑(page);
  } finally { await context.close(); }
}
const 浮 = (page: Page) => page.locator(".trunc-tip.is-on");

it("点被截断的名字出全文，不出屏", () => open(async (page) => {
  await page.locator("#长").tap();
  await 浮(page).waitFor();
  expect(await 浮(page).innerText()).toContain("的客户名称");
  const r = (await 浮(page).boundingBox())!;
  expect(r.x).toBeGreaterThanOrEqual(0);
  expect(r.x + r.width).toBeLessThanOrEqual(390);
}));

it("没截断的不出", () => open(async (page) => {
  await page.locator("#短").tap();
  await page.waitForTimeout(300);
  expect(await 浮(page).count()).toBe(0);
}));

it("名字是链接照旧跳转，可点的行照旧点到，都不弹浮层", () => open(async (page) => {
  await page.locator("#链").tap();
  await page.waitForURL(/#/);
  await page.locator("#行").tap();
  await page.waitForFunction(() => (window as unknown as { __行?: boolean }).__行);
  await page.waitForTimeout(300);
  expect(await 浮(page).count()).toBe(0);
}));

it("点别处、滚动都收起", () => open(async (page) => {
  await page.locator("#长").tap();
  await 浮(page).waitFor();
  await page.locator("#别处").tap();
  await 浮(page).waitFor({ state: "detached" });
  await page.locator("#长").tap();
  await 浮(page).waitFor();
  await page.evaluate(() => window.scrollBy(0, 100));
  await 浮(page).waitFor({ state: "detached" });
}));
