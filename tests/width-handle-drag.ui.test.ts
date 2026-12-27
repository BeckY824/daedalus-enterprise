/**
 * 拖宽缝：左栏右内边距是 0、导航链接铺到右沿，第一步把栏撑宽后按下点落在链接上。
 * 按下时不拦默认动作，浏览器就开始原生拖链接、发 pointercancel，拖拽走一步就停。
 */
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { 读全局样式 } from "./css-read";

let browser: Browser; let bundle: string;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `import React from 'react';import {createRoot} from 'react-dom/client';
    import WidthHandle, {左栏把手} from '@/components/WidthHandle';
    createRoot(document.getElementById('root')).render(<div className="shell"><nav className="rail"><a className="rail-item" href="/customers"><b>客户</b></a><WidthHandle 规格={左栏把手} /></nav><main>正文</main></div>);`,
    loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 60_000);
afterAll(async () => { await browser?.close(); });

it("贴着链接按下往右拖：一直跟手、松手记住；按过之后方向键可用，双击回默认", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); page.setDefaultTimeout(5000);
  try {
    await page.route("http://ent.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://ent.test/dashboard");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    const 缝 = page.getByRole("separator", { name: /调整左栏宽度/ });
    await page.locator(".rail-resizer[data-ready]").waitFor({ state: "attached" });
    const 栏宽 = () => page.locator("nav.rail").evaluate(el => Math.round(el.getBoundingClientRect().width));
    const 原宽 = await 栏宽();
    const 框 = (await 缝.boundingBox())!;
    const 链接框 = (await page.locator("a.rail-item").boundingBox())!;
    // 按在缝的左半边，和链接贴着的那一侧
    const x = 框.x + 2, y = 链接框.y + 链接框.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 60, y, { steps: 8 });
    await page.mouse.up();
    expect(await 栏宽()).toBe(原宽 + 60);
    // 焦点在缝上（方向键可用），但鼠标点的不亮键盘焦点样式
    expect(await 缝.evaluate(el => [el === document.activeElement, el.matches(":focus-visible")])).toEqual([true, false]);
    expect(await page.evaluate(() => localStorage.getItem("rail-w"))).toBe(String(原宽 + 60));
    await page.keyboard.press("ArrowRight");
    expect(await 栏宽()).toBe(原宽 + 68);
    await 缝.dblclick();
    expect(await 栏宽()).toBe(原宽);
    expect(await page.evaluate(() => localStorage.getItem("rail-w"))).toBeNull();
  } finally { await page.close(); }
});
