/**
 * T-1579：手机首页对话里打字时，发送钮被底部导航盖住。
 * 对话里那条输入框是 .cli-paper 这条 flex 列的最后一格（position: static），贴底的底栏正好压在它上面。
 * 输入框用真的 AskBox；外层的类名照 AppShell 小屏那支和 HomeChat。视口高 460 代替键盘弹出后页面变矮（安卓 / 飞书内置浏览器）。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import AskBox from '@/components/AskBox';
    function 框(){const [v,setV]=useState('问一句');return <AskBox value={v} onChange={setV} onSubmit={()=>{window.__发=(window.__发||0)+1}} placeholder="问" 栏左={<span>+</span>}/>;}
    window.__render=()=>createRoot(document.getElementById('box')).render(<框/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function open(width: number, height: number, 有对话: boolean) {
  const 手机 = width < 768;
  const page = await browser.newPage({ viewport: { width, height }, isMobile: 手机, hasTouch: 手机 }); page.setDefaultTimeout(5000);
  const 壳 = `<div class="ant-layout${手机 ? " has-bottom-nav" : ""}" style="min-height:100vh">
    <header class="m-top" style="height:48px;flex:none"></header>
    <main class="ant-layout-content app-content"><div class="page-fade"><div class="cli ${有对话 ? "" : "cli-empty "}cli-paper"><div class="cli-ck"><div class="cli-ck-g"><div class="cli-col cli-frame">
      <div class="cli-head"></div>
      ${有对话 ? `<div class="cli-log">${"<div>一行回答</div>".repeat(40)}<div></div></div>` : `<div class="cli-welcome">你好</div>`}
      <div class="cli-composer${有对话 ? " cli-composer-sticky" : ""}"><div id="box"></div></div>
    </div></div></div></div></div></main>
    <nav class="m-bottom-nav">${["首页", "客户", "速记", "跟进"].map((t) => `<a class="m-bottom-tab">${t}</a>`).join("")}</nav></div>`;
  await page.route("http://send.test/**", (r) => r.fulfill({ contentType: "text/html", body: `<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'><style>body{margin:0}.ant-layout{display:flex;flex-direction:column}</style>${壳}` }));
  await page.goto("http://send.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  await page.locator(".cli-send").waitFor();
  return page;
}

const 量 = `(()=>{const b=document.querySelector('.cli-send').getBoundingClientRect(),n=document.querySelector('.m-bottom-nav').getBoundingClientRect(),c=document.querySelector('.cli-composer');
  const 点到=[b.top+1,(b.top+b.bottom)/2,b.bottom-1].every(y=>!!document.elementFromPoint((b.left+b.right)/2,y)?.closest('.cli-send'));
  return {顶:b.top,底:b.bottom,栏顶:n.height?n.top:innerHeight,栏高:n.height,点到,下外边距:getComputedStyle(c).marginBottom}})()`;
type 数 = { 顶: number; 底: number; 栏顶: number; 栏高: number; 点到: boolean; 下外边距: string };

it("390 宽有对话：没聚焦和页面变矮后聚焦，发送钮整颗露在底栏上面、点得到", async () => {
  for (const h of [844, 460]) {
    const page = await open(390, h, true);
    try {
      if (h === 460) await page.locator("textarea").tap();
      const r = (await page.evaluate(量)) as 数;
      expect(r.栏高, "键盘弹出、页面很矮时底栏收起（T-1648）").toBe(h === 460 ? 0 : 56);
      expect(r.顶).toBeGreaterThan(0);
      expect(r.底).toBeLessThanOrEqual(r.栏顶);
      expect(r.点到).toBe(true);
      await page.locator("textarea").tap();
      await page.touchscreen.tap(...(await page.locator(".cli-send").boundingBox().then((b) => [b!.x + b!.width / 2, b!.y + b!.height / 2] as const)));
      expect(await page.evaluate("window.__发")).toBe(1);
      expect(page.url()).toBe("http://send.test/");
    } finally { await page.close(); }
  }
});

it("390×460 写到五行：发送钮仍在屏内、点得到", async () => {
  const page = await open(390, 460, true);
  try {
    await page.locator("textarea").fill("一\n二\n三\n四\n五");
    const r = (await page.evaluate(量)) as 数;
    expect(r.顶).toBeGreaterThan(48);
    expect(r.底).toBeLessThanOrEqual(r.栏顶);
    expect(r.点到).toBe(true);
  } finally { await page.close(); }
});

it("没对话时照旧点得到、不加下外边距；电脑宽不变", async () => {
  for (const [w, h, 有对话] of [[390, 460, false], [1280, 800, true]] as const) {
    const page = await open(w, h, 有对话);
    try {
      await page.locator("textarea").focus();
      const r = (await page.evaluate(量)) as 数;
      expect(r.下外边距).toBe("0px");
      expect(r.点到).toBe(true);
    } finally { await page.close(); }
  }
});
