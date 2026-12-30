/** T-1506 发货待办页顶上的「先停下」：点知道了那条消失；回包丢了能再点；看别人视角没有按钮；390 宽不溢出 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { 读全局样式 } from "./css-read";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fx", pluginData: code }));
  stub(/^next\/navigation$/, "const r={refresh(){},push(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/\.css$/, "");
  stub(/ViewAsContext$/, "export const useViewAs=()=>window.__看||null;");
  stub(/stop-actions$/, "export const 知道停下了动作=async(id)=>{(window.__调||=[]).push(id);if(window.__丢){window.__丢=false;throw new Error('Failed to fetch');}return {ok:true}};");
  b.onLoad({ filter: /.*/, namespace: "fx" }, (a) => ({ contents: a.pluginData as string, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import StopNotices from '@/packs/finance/ui/shipping/StopNotices';
    const 长='很长的编造项目名'.repeat(8);
    createRoot(document.getElementById('root')).render(<App><i>好了</i><StopNotices 行们={window.__空?[]:[{id:'a',title:'项目「甲」取消了，先停下'},{id:'b',title:'项目「'+长+'」取消了，先停下'}]}/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin] })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(景: Record<string, unknown> = {}) {
  const page = await browser.newPage({ viewport: { width: 390, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://proj.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://proj.test/");
  await page.evaluate((v) => { Object.assign(window, v); }, 景);
  await page.addScriptTag({ content: bundle });
  await page.getByText("好了").waitFor();
  return page;
}

it("点知道了：只少那一条；390 宽不溢出", async () => {
  const page = await 开();
  const 条 = page.getByText(/先停下/);
  expect(await 条.count()).toBe(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "知道了" }).first().click();
  await expect.poll(() => 条.count()).toBe(1);
  expect(await page.evaluate(() => (window as unknown as { __调: string[] }).__调)).toEqual(["a"]);
  await page.close();
});
it("字长也看得全：375 宽换行，不截成一行（T-1717）", async () => {
  const page = await 开();
  await page.setViewportSize({ width: 375, height: 800 });
  await page.addStyleTag({ content: 读全局样式() });
  const 字 = page.locator(".ship-stop .sc-bar-text").nth(1);
  const 量 = await 字.evaluate((el) => ({ 宽够: el.scrollWidth <= el.clientWidth, 高: el.getBoundingClientRect().height, 行: parseFloat(getComputedStyle(el).lineHeight), 换: getComputedStyle(el).whiteSpace }));
  expect(量).toMatchObject({ 宽够: true, 换: "normal" });
  expect(量.高).toBeGreaterThan(量.行 * 1.5);
  await page.close();
});
it("回包丢了：那条还在、说没成，再点一次就消失", async () => {
  const page = await 开({ __丢: true });
  await page.getByRole("button", { name: "知道了" }).first().click();
  await page.getByRole("alert").filter({ hasText: "项目「甲」" }).locator(".slist-err").waitFor();
  await page.getByRole("button", { name: "知道了" }).first().click();
  await expect.poll(() => page.getByText(/先停下/).count()).toBe(1);
  await page.close();
});
it("看别人视角：看得到，没有按钮；没有通知：什么都不多出来", async () => {
  const page = await 开({ __看: { name: "编造" } });
  expect(await page.getByText(/先停下/).count()).toBe(2);
  expect(await page.getByRole("button").count()).toBe(0);
  await page.close();
  const 空 = await 开({ __空: true });
  expect(await 空.locator(".ship-stop").count()).toBe(0);
  await 空.close();
});
