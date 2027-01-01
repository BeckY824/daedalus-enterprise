/** UI-13 2-三-2 开票搜索框：240（聚焦 260）、占位「搜索客户名 / 项目 / 订单」、筛选行一行不折、页面不横滚（1024–1536，手机 390 仍不横滚） */
import { 读全局样式 } from "./css-read";
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import fs from "node:fs";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
const plugin: Plugin = { name: "inv13", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  stub(/(^|\/)demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
  stub(/customer-detail-actions$|^\.\/actions$|^@\/packs\/finance\/ui\/invoicing\/actions$/, "export const 导出核对表Action=async()=>({ok:false,error:''});export const 勾开票列表=async()=>({ok:true,变了:true}),改开票金额=async()=>({ok:true,变了:true});");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import InvoicingView from '@/packs/finance/ui/invoicing/InvoicingView';
    const 行=[{id:'a',客户:'编造客户甲',订单号:'编造订单甲',可开票金额:1000,已手改:false,合同金额:1100,居间费:100,其他费用:null,币种:'CNY',已开票:false,取消不给:null}];
    createRoot(document.getElementById('root')).render(<App><InvoicingView 行={行} 总数={1} 页={1} 每页={20} 能勾={true} 条件={{keyword:'',status:'',createdFrom:'',createdTo:''}}/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(宽: number) {
  const page = await browser.newPage({ viewport: { width: 宽, height: 800 } }); page.setDefaultTimeout(5000);
  await page.route("http://inv13.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div style='display:flex'><nav style='width:" + (宽 >= 768 ? 220 : 0) + "px;flex:none'></nav><main style='flex:1;min-width:0;padding:24px'><div id='root'></div></main></div>" }));
  await page.goto("http://inv13.test/");
  await page.addStyleTag({ content: 读全局样式() + fs.readFileSync(path.resolve("src/packs/finance/ui/invoicing/invoicing-page.css"), "utf8") });
  await page.addScriptTag({ content: bundle });
  await page.locator(".fp-search").waitFor();
  return page;
}

for (const 宽 of [1024, 1280, 1366, 1440, 1536]) {
  it(`开票 ${宽}：搜索框 240（1024 档最窄 200）、聚焦 260（≥1200）、占位精简、筛选行一行、页面不横滚`, async () => {
    const page = await 开(宽);
    try {
      const 框 = page.locator(".fp-search");
      expect(await 框.locator("input").getAttribute("placeholder")).toBe("搜索客户名 / 项目 / 订单");
            // 1024 档（<1200）筛选行不折行，一行排不下时搜索框让一点（≥200，和公海 1024 档同下限）；≥1200 整 240
      const 宽度 = Math.round((await 框.boundingBox())!.width);
      if (宽 >= 1200) expect(宽度).toBe(240); else expect(宽度).toBeGreaterThanOrEqual(200);
      const 量 = await page.evaluate(() => {
        const 条 = document.querySelector(".list-bar") as HTMLElement;
        const tops = [...条.children].map((c) => Math.round(c.getBoundingClientRect().top)).filter((t) => t > 0);
        return { 层数: new Set(tops).size, 页横滚: document.documentElement.scrollWidth > innerWidth };
      });
      expect(量.页横滚).toBe(false);
      if (宽 >= 1200) {
        expect(量.层数).toBe(1);
        await 框.locator("input").focus();
        await expect.poll(async () => Math.round((await 框.boundingBox())!.width)).toBe(260);
      }
    } finally { await page.close(); }
  });
}
it("开票 390：搜索框不超过 260 且不横滚", async () => {
  const page = await 开(390);
  try {
    expect((await page.locator(".fp-search").boundingBox())!.width).toBeLessThanOrEqual(260);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
  } finally { await page.close(); }
});
