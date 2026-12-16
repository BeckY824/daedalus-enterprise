/**
 * 客户属性看板（没开项目模式的企业版）搜索时只画有客户的列（12-16 同类显示补齐）：
 * 有已生效搜索词：只画本页有客户的列，写「搜到 N 位客户」（N 是总数，分页时说明列里是本页的）；0 个写「没有搜到「词」」；没搜词一列不少。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "cust-board-search", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/components\/EmptyState$/, "export default function E({title,hint}){return <div>{title}<i>{hint}</i></div>}");
  stub(/^next\/link$/, "export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);");
  b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import CustomerBoard from '@/app/(app)/customers/CustomerBoard';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    const 行=(i,属)=>({id:'c'+i,name:'客户'+i,customerAttr:属,salesOwnerName:'王'+i,extra:{},pool:false});
    const root=createRoot(document.getElementById('root'));
    window.__画=(o)=>root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}>
      <CustomerBoard 行们={o.属们.map((a,i)=>行(i,a))} 字典={['甲类','乙类','丙类'].map(name=>({name,active:true}))} 加载中={false} 页={1} 每页={o.每页||20} 总数={o.总数} 翻页={()=>{}} 去={()=>{}} 搜索词={o.词||''}/>
    </BusinessProvider></App></ConfigProvider>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [桩], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(o: { 属们: string[]; 总数: number; 词?: string; 每页?: number }): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  await page.route("http://cb.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<!doctype html><meta charset='utf-8'><main class='app-content'><div id='root'></div></main>" }));
  await page.goto("http://cb.test/customers");
  await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: 包 });
  if (errors.length) throw new Error(errors.join('; '));
  await page.evaluate((x) => (window as unknown as { __画: (x: object) => void }).__画(x), o);
  await page.waitForTimeout(300);
  if (errors.length) throw new Error(errors.join('; ').slice(0, 600));
  return { page, errors };
}

it("没搜词：每个属性列都画（含空列），不写搜到几位", async () => {
  const { page, errors } = await 开({ 属们: ["乙类"], 总数: 1 });
  try {
    await page.locator(".pipe").waitFor();
    expect(await page.locator(".pipe-col").count()).toBeGreaterThanOrEqual(3);
    expect(await page.locator(".pipe-found").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("有搜索词：只画有客户的列，写「搜到 N 位客户」；分页时 N 是总数并说明列里是本页的", async () => {
  const 单页 = await 开({ 属们: ["乙类", "乙类"], 总数: 2, 词: "客户" });
  try {
    await 单页.page.locator(".pipe-card").first().waitFor();
    expect(await 单页.page.locator(".pipe-col").count()).toBe(1);
    expect(await 单页.page.locator(".pipe-found").innerText()).toBe("搜到 2 位客户");
    expect(单页.errors).toEqual([]);
  } finally { await 单页.page.close(); }
  const 多页 = await 开({ 属们: ["乙类", "乙类"], 总数: 45, 词: "客户", 每页: 2 });
  try {
    await 多页.page.locator(".pipe-card").first().waitFor();
    expect(await 多页.page.locator(".pipe-col").count()).toBe(1);
    expect(await 多页.page.locator(".pipe-found").innerText()).toBe("搜到 45 位客户（以下分列的是本页的 2 位）");
  } finally { await 多页.page.close(); }
});

it("搜到 0 位：不画空列，写「没有搜到「词」」", async () => {
  const { page, errors } = await 开({ 属们: [], 总数: 0, 词: "没有的词" });
  try {
    await page.locator("[data-testid=pipe-search-none]").waitFor();
    expect(await page.locator("[data-testid=pipe-search-none]").innerText()).toContain("没有搜到「没有的词」");
    expect(await page.locator(".pipe-col").count()).toBe(0);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
