/**
 * 问版本失败走 60 秒兜底（行为）：版本接口回 500（服务端算版本出错），回到这页
 *   - 距上次到这页不足 60 秒：不 router.refresh
 *   - 满 60 秒（没到 300 秒）：router.refresh 一次
 * next/navigation 换成假的（路径可切、router.refresh 计数），其余用真的 PageFreshness。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
beforeAll(async () => {
  const 假导航 = `
    import {useSyncExternalStore} from 'react';
    const 们=new Set();let 路=location.pathname;
    window.__去=(p)=>{路=p;们.forEach(f=>f())};window.__刷=0;
    const 订=(f)=>{们.add(f);return()=>们.delete(f)};
    const 路由={refresh(){window.__刷++},push(){},replace(){},back(){},forward(){},prefetch(){}};
    export const usePathname=()=>useSyncExternalStore(订,()=>路,()=>路);
    export const useSearchParams=()=>new URLSearchParams();
    export const useRouter=()=>路由;
  `;
  bundle = (await build({
    stdin: { contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';
      import PageFreshness from '@/components/PageFreshness';
      createRoot(document.getElementById('root')).render(<PageFreshness/>);
    `, loader: "tsx", resolveDir: process.cwd() },
    bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") },
    plugins: [{ name: "假导航", setup(b) {
      b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: "next-navigation-stub", namespace: "stub" }));
      b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: 假导航, loader: "js", resolveDir: process.cwd() }));
    } }],
    define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type 窗 = Window & { __去(p: string): void; __刷: number; __拨(ms: number): void };
const 去 = async (page: Page, p: string) => { await page.evaluate((p) => (window as unknown as 窗).__去(p), p); await page.waitForTimeout(150); };
const 刷了 = (page: Page) => page.evaluate(() => (window as unknown as 窗).__刷);

it("版本接口回 500：回到这页距上次不足 60 秒不刷新，满 60 秒才刷新一次", async () => {
  const page = await browser.newPage();
  page.setDefaultTimeout(5000);
  try {
    // 只拨 Date.now：「过了多久」= 往后加偏移（不管住 React 调度的计时器）
    await page.addInitScript(() => { const 原 = Date.now.bind(Date); let 偏 = 0; Date.now = () => 原() + 偏; (window as unknown as 窗).__拨 = (ms) => { 偏 = ms; }; });
    await page.route("http://fresh.test/api/page-version**", (r) => r.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ error: "算版本失败" }) }));
    await page.route("http://fresh.test/projects/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://fresh.test/projects/p1");
    await page.addScriptTag({ content: bundle });
    await page.waitForTimeout(300);
    expect(await 刷了(page), "第一次到这页没有可比的上次").toBe(0);
    const 拨 = (秒: number) => page.evaluate((ms) => (window as unknown as 窗).__拨(ms), 秒 * 1000);
    await 拨(30);
    await 去(page, "/customers"); // 没纳入的页，换走
    await 去(page, "/projects/p1");
    expect(await 刷了(page), "30 秒内回来不刷").toBe(0);
    await 拨(70);
    await 去(page, "/customers");
    await 去(page, "/projects/p1");
    await expect.poll(() => 刷了(page), { message: "满 60 秒回来刷一次" }).toBe(1);
  } finally { await page.close(); }
});
