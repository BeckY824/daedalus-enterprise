/**
 * T-1757：办完自己就看不到这条了，404 页先只写「正在返回」（lib/leaving.ts + components/LeavingCover.tsx）。
 * 计时用浏览器里的假时钟。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "nav", setup(b) {
  b.onResolve({ filter: /^next\/navigation$/ }, a => ({ path: a.path, namespace: "fixture" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const usePathname=()=>location.pathname;export const useRouter=()=>({replace(u){window.__跳=u},push(u){window.__跳=u}});", loader: "js" }));
} };
beforeAll(async () => {
  包 = (await build({ stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import LeavingCover from '@/components/LeavingCover';import NavGone from '@/components/NavGone';import {记左栏去} from '@/lib/list-return';import {盖着办,正在离开} from '@/lib/leaving';
    let root;
    window.__办=(走)=>盖着办(async()=>{if(走==='抛')throw new Error('x');return 走},x=>x===true).catch(()=>{});
    window.__在=正在离开;
    window.__慢办=()=>{window.__办完=盖着办(()=>new Promise(r=>setTimeout(()=>r(true),10000)),x=>x)};
    window.__左栏回来=()=>{root?.unmount();记左栏去(location.pathname,'/customers');root=createRoot(document.getElementById('root'));root.render(<NavGone><LeavingCover><p>没有找到这条记录</p></LeavingCover></NavGone>)};
    window.__摆=()=>{root?.unmount();root=createRoot(document.getElementById('root'));root.render(<LeavingCover><p>没有找到这条记录</p></LeavingCover>)};
  ` }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 窗 = { __办: (走: boolean | string) => Promise<void>; __在: (p: string) => boolean; __摆: () => void };
const 详情 = "/customers/a";

async function 开(跑: (page: Page) => Promise<void>) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    await page.clock.install();
    await page.route("http://leaving.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://leaving.test" + 详情); await page.addScriptTag({ content: 包 });
    await 跑(page);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
}
const 办 = (page: Page, 走: boolean | string) => page.evaluate(x => (window as unknown as 窗).__办(x), 走);
const 摆 = (page: Page) => page.evaluate(() => (window as unknown as 窗).__摆());
const 在 = (page: Page) => page.evaluate(p => (window as unknown as 窗).__在(p), 详情);
const 字 = (page: Page) => page.locator("#root").innerText();

it("办成、自己看不到了：只写「正在返回」", () => 开(async (page) => {
  await 办(page, true); await 摆(page);
  await expect.poll(() => 字(page)).toBe("正在返回");
}));

it.each([["没成、挂审批、还看得到", false], ["动作抛错", "抛"]] as const)("%s：撤掉记号", (_名, 走) => 开(async (page) => {
  await 办(page, 走);
  expect(await 在(page)).toBe(false);
  await 摆(page);
  await expect.poll(() => 字(page)).toBe("没有找到这条记录");
}));

it("按后退：不再盖", () => 开(async (page) => {
  await 办(page, true);
  await page.evaluate(() => window.dispatchEvent(new PopStateEvent("popstate")));
  await 摆(page);
  await expect.poll(() => 字(page)).toBe("没有找到这条记录");
}));

it("8 秒没跳走：照常显示没有找到，记号也撤掉", () => 开(async (page) => {
  await 办(page, true); await 摆(page);
  await expect.poll(() => 字(page)).toBe("正在返回");
  await page.clock.runFor(8000);
  await expect.poll(() => 字(page)).toBe("没有找到这条记录");
  expect(await 在(page)).toBe(false);
}));

it("跳走后 404 页卸掉，再打开同一条不盖", () => 开(async (page) => {
  await 办(page, true); await 摆(page);
  await expect.poll(() => 字(page)).toBe("正在返回");
  await 摆(page);
  await expect.poll(() => 字(page)).toBe("没有找到这条记录");
}));

it("平时打开不存在的客户、整页刷新、打开别的记录：立刻显示没有找到", () => 开(async (page) => {
  await 摆(page);
  await expect.poll(() => 字(page)).toBe("没有找到这条记录");
  await 办(page, true);
  await page.evaluate(() => history.pushState(null, "", "/customers/b"));
  await 摆(page);
  await expect.poll(() => 字(page)).toBe("没有找到这条记录");
}));

const 左栏回来 = (page: Page) => page.evaluate(() => (window as unknown as { __左栏回来: () => void }).__左栏回来());
const 跳到 = (page: Page) => page.evaluate(() => (window as unknown as { __跳?: string }).__跳 ?? null);

it("左栏回到这位再办掉自己：只写「正在返回」，不另跳左栏那张列表、不盖掉要留的话", () => 开(async (page) => {
  await 办(page, true); await 左栏回来(page);
  await expect.poll(() => 字(page)).toBe("正在返回");
  expect(await 跳到(page)).toBe(null);
  expect(await page.evaluate(() => sessionStorage.getItem("crm:landing-note"))).toBe(null);
}));

it("左栏回来、不是刚办的、真看不到了：照旧送回列表并说一句", () => 开(async (page) => {
  await 左栏回来(page);
  await expect.poll(() => 跳到(page)).toBe("/customers");
  expect(await page.evaluate(() => sessionStorage.getItem("crm:landing-note"))).toContain("现在看不到了");
}));

it("动作 10 秒才回来：照样盖；从办成那一刻起算 8 秒", () => 开(async (page) => {
  await page.evaluate(() => { (window as unknown as { __慢办: () => void }).__慢办(); });
  await page.clock.runFor(10_000);
  await page.evaluate(() => (window as unknown as { __办完: Promise<unknown> }).__办完);
  await page.clock.runFor(7000);
  expect(await 在(page)).toBe(true);
  await 摆(page);
  await expect.poll(() => 字(page)).toBe("正在返回");
}));
