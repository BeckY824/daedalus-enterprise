/**
 * 公海先出行（1214A-06）：行先出来，数字后到。数没到：各池 / 页头 / 分页的数那一格只留固定宽空位、页面上没有「0」；到了填上；取失败写「没取到」。
 * 时间：行里的时间是一个固定的老时刻，不依赖真实今天。
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, bundle: string;
beforeAll(async () => {
  const 插件: Plugin = { name: "pool-late-counts", setup(b) {
    const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
    const 好 = "async()=>({ok:true,updated:0})";
    stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
    stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
    stub(/customers\/pool-actions$/, `const f=${好};export const 领取=f,分配公海=f,撤销公海=f;`);
    stub(/\/projects\/actions$/, 补全动作桩("src/app/(app)/projects/actions.ts", `export const 领取项目=${好};`));
    stub(/^@\/app\/\(app\)\/demo-data$/, "export const 查演示数据状态=async()=>({可灌:false,可清:false}),灌一套演示数据=async()=>({ok:true}),清除演示数据=灌一套演示数据;");
    stub(/^\.\/actions$/, `const f=${好};export const 标无效客户=f,恢复有效客户=f,分配公海项目=f,撤销公海项目=f;`);
    b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
  } };
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import Pool from '@/app/(app)/pool/PoolView';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import {快捷们} from '@/lib/enterprise/unified-pool';
    const 现在='2000-01-01T00:00:00.000Z';
    const 行=(i)=>({id:'c:'+i,种:'客户',customerId:String(i),projectId:null,客户名:'客户'+i,项目名:null,进程:null,进程明细:null,属性:'线索池',最后跟进:现在,入池时间:现在,创建时间:现在,类:'主动退回',累计:0,入池原因:'退回',快捷:null,原负责人是我:false});
    window.__render=(模式)=>{
      let 好,坏;
      const 计数=new Promise((res,rej)=>{好=res;坏=rej;});
      window.__到=()=>好({总数:1234,分项:{客户:1234,项目:0},快捷数:Object.fromEntries(快捷们.map(k=>[k,7])),属性数:{全部:1234,线索池:1000,商机池:200,订单池:30,客户池:4},隐藏历史数:0,本线数:1200,别线数:34});
      window.__败=()=>好(null);
      createRoot(document.getElementById('root')).render(<App><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}>
        <div style={{display:'flex'}}><main style={{flex:1,minWidth:0,padding:12}}>
          <Pool 行={[行(1),行(2),行(3)]} 当前页={1} pageSize={20} 截断={false} 库里有 计数={计数} 计数键="k" 有分线 filters={{keyword:'',attr:'',quick:'',sort:''}} 能分配 users={[]} 持有={null}/>
        </main></div></BusinessProvider></App>);
    };
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, loader: { ".css": "empty" }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [插件], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 开 = async (w: number): Promise<{ page: Page; errors: string[] }> => {
  const page = await browser.newPage({ viewport: { width: w, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://route.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://route.test/pool"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate(() => (window as unknown as { __render: () => void }).__render());
  return { page, errors };
};

it("数没到：行先在、数的位置是空格不是 0；到了填上；格子宽度不撑开版面", async () => {
  const { page, errors } = await 开(1440);
  try {
    await page.locator("tbody tr", { hasText: "客户1" }).first().waitFor();
    // 没到：池子行和页头没有数字、没有「0」；占位格在
    expect(await page.locator(".pool-n-wait").count()).toBeGreaterThan(3);
    const 池前 = (await page.locator(".pool-pools").innerText()).replace(/\s+/g, " ");
    expect(池前).not.toMatch(/\d/);
    expect(await page.locator(".pool-head-n").innerText()).not.toMatch(/\d/);
    expect(await page.locator("body").innerText()).not.toContain("没取到");
    const 前宽 = await page.locator(".pool-pools").evaluate(e => e.getBoundingClientRect().width);
    await page.evaluate(() => (window as unknown as { __到: () => void }).__到());
    await page.locator(".pool-head-n", { hasText: "1,234" }).waitFor();
    expect(await page.locator(".pool-n-wait").count()).toBe(0);
    expect((await page.locator(".pool-pools").innerText()).replace(/\s+/g, " ")).toContain("线索池 1,000");
    expect(await page.locator('[data-testid="pool-line-split"]').innerText()).toContain("1,200");
    // 先留好的格子：数到了以后池子行不比之前窄太多（占位 3 个字符宽，数字至多 5 位，只会略宽，不会整行重排）
    const 后宽 = await page.locator(".pool-pools").evaluate(e => e.getBoundingClientRect().width);
    expect(后宽).toBeGreaterThanOrEqual(前宽 - 1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});

it("数取失败：写「没取到」，不写 0", async () => {
  const { page, errors } = await 开(1440);
  try {
    await page.locator("tbody tr", { hasText: "客户1" }).first().waitFor();
    await page.evaluate(() => (window as unknown as { __败: () => void }).__败());
    await page.locator(".pool-n-fail").first().waitFor();
    const 字 = (await page.locator(".pool-pools").innerText()).replace(/\s+/g, " ");
    expect(字).toContain("没取到");
    expect(字).not.toMatch(/\d/);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
