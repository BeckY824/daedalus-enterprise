/**
 * 预览包 C · P0-1：客户详情悬停整块区域时，TruncTip 不再把区域里的项目 / 沟通 / 待办文字全拼成半屏浮层。
 * 真 TruncTip + globals.css：整块区域（role=region / section）溢出藏住一截、鼠标停在里面不弹；一段真被截了的字照旧弹。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "trunc-region", setup(b) {
  b.onResolve({ filter: /^next\/navigation$/ }, a => ({ path: a.path, namespace: "fixture" }));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: "export const usePathname=()=>'/c';", loader: "js" }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import TruncTip from '@/components/TruncTip';
    const 行们 = Array.from({length: 12}, (_, i) => <div key={i} className='行'>项目沟通待办第 {i} 行文字</div>);
    createRoot(document.getElementById('root')).render(<div style={{padding: 20}}><TruncTip/>
      <div role='region' id='区' aria-label='项目' style={{height: 60, overflow: 'hidden', width: 300, border: '1px solid #ccc'}}>{行们}</div>
      <section id='节' style={{height: 60, overflow: 'hidden', width: 300, border: '1px solid #ccc', marginTop: 20}}>{行们}</section>
      <div id='空' style={{height: 60, overflow: 'hidden', width: 300, marginTop: 20}}><div className='empty-state'><div className='行'>还没有项目</div><div>说明一行</div><div style={{height: 80}}><button>新建</button></div></div></div>
      <table style={{tableLayout: 'fixed', width: 120, marginTop: 20}}><tbody><tr className='ant-table-placeholder'><td id='空格' className='ant-table-cell' style={{overflow: 'hidden', whiteSpace: 'nowrap'}}><div className='行'>没有符合条件的客户，换个条件再试一次看看</div></td></tr></tbody></table>
      <div id='短' style={{width: 80, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 20}}>一段很长很长很长很长很长的客户名称会被截</div>
    </div>);`, resolveDir: process.cwd(), loader: "jsx" },
    bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

it("悬停整块区域（role=region / section）不弹浮层；一段真被截了的字照旧弹全文", async () => {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } }); page.setDefaultTimeout(5000);
  try {
    await page.route("http://trunc-region.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}</style><div id='root'></div>" }));
    await page.goto("http://trunc-region.test/");
    await page.addStyleTag({ content: 读全局样式() });
    await page.addScriptTag({ content: bundle });
    await page.locator("#短").waitFor();
    for (const id of ["区", "节", "空", "空格"]) {
      await page.locator(`#${id} .行`).first().hover();
      await page.waitForTimeout(400);
      expect(await page.locator(".trunc-tip.is-on").count(), `悬停 #${id} 不该弹`).toBe(0);
    }
    await page.locator("#短").hover();
    await page.locator(".trunc-tip.is-on").waitFor();
    expect(await page.locator(".trunc-tip.is-on").innerText()).toContain("一段很长很长");
  } finally { await page.close(); }
});
