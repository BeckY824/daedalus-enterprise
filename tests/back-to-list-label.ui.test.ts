/**
 * 详情页页头「← 返回…列表」（BackToList）返回字和页名一致（#381 实操，PR #384 审查补组件级断言）：
 *   项目模式（企业版 + projectMode）线索页叫「新线索」，回去那一行写「返回新线索列表」；不开项目模式照旧「返回线索列表」。
 *   记过地址的（sessionStorage 里最近看的是线索第 2 页）带页码。lib/list-return 的 回列表文字 另有单测（tests/list-return.test.ts），这里钉组件传的叫法
 */
import { beforeAll, afterAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string; let 走包: string;
const plugin: Plugin = { name: "back-to-list-label", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "stub", pluginData: code }));
  stub(/^next\/link$/, "import React from 'react';export default function L({href,prefetch,...p}){return <a href={href} {...p}/>}");
  stub(/^next\/navigation$/, "export const useRouter=()=>({push(){},refresh(){},replace(){}});import {useSyncExternalStore as u} from 'react';const s=(f)=>{window.addEventListener('nav',f);return ()=>window.removeEventListener('nav',f)};export const usePathname=()=>u(s,()=>location.pathname);export const useSearchParams=()=>new URLSearchParams(u(s,()=>location.search));");
  b.onLoad({ filter: /.*/, namespace: "stub" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import BackToList from '@/components/BackToList';import {记地址} from '@/lib/list-return';
    if (window.__记) 记地址('线索', window.__记);
    createRoot(document.getElementById('root')).render(<>
      <div id="pm"><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><BackToList 默认="线索"/></BusinessProvider></div>
      <div id="plain"><BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:false}}><BackToList 默认="线索"/></BusinessProvider></div>
    </>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" });
  bundle = r.outputFiles[0].text;
  走包 = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {usePathname} from 'next/navigation';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
    import BackToList,{开票叫财务Provider} from '@/components/BackToList';import {ListMemory} from '@/components/ListReturn';
    window.__去=(h)=>{history.pushState(null,'',h);window.dispatchEvent(new Event('nav'))};
    function App(){const p=usePathname();return <BusinessProvider value={{...DEFAULT_BUSINESS,projectMode:true}}><ListMemory/><span id="here">{p}</span><开票叫财务Provider value={!!window.__财务}>{p==='/customers'&&<table><tbody><tr data-row-key='r1'><td><div style={{height:3000}}/></td></tr></tbody></table>}{p.startsWith('/projects/')&&<BackToList 默认='项目'/>}{p.startsWith('/customers/')&&<BackToList/>}{(p==='/projects'||p==='/leads')&&<BackToList 不看最近/>}</开票叫财务Provider></BusinessProvider>}
    createRoot(document.getElementById('root')).render(<App/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/*
  从哪进来写回哪（T-1107）：真的 ListMemory + BackToList，换页用桩的 usePathname。
  开票、复盘、渠道、公海、首页点进客户，左上写的、回的都是刚才那一页；按箭头在两位客户间换还是回原来那页
*/
async function 走(步: string[], 财务 = false) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://back.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto(`http://back.test${步[0]}`);
  await page.evaluate((v) => { (window as unknown as { __财务: boolean }).__财务 = v; }, 财务);
  await page.addScriptTag({ content: 走包 });
  for (const 去 of 步.slice(1)) {
    await page.evaluate((h) => (window as unknown as { __去: (h: string) => void }).__去(h), 去);
    await page.waitForFunction((h) => document.querySelector("#here")?.textContent === h.split("?")[0], 去);
  }
  const r = await page.locator("[data-testid=back-to-list]").evaluate((a) => ({ 字: a.textContent?.trim(), 去: a.getAttribute("href") }));
  expect(errors).toEqual([]);
  await page.close();
  return r;
}

it("开票、复盘、首页点进客户：写的和回的都是刚才那一页（先看过渠道列表也不串）", async () => {
  expect(await 走(["/channels", "/invoicing?page=2", "/customers/c1"])).toEqual({ 字: "返回开票", 去: "/invoicing?page=2" });
  // 财务板块开着：左栏叫「财务」，返回也叫财务
  expect(await 走(["/channels", "/invoicing", "/customers/c1"], true)).toEqual({ 字: "返回财务", 去: "/invoicing" });
  expect(await 走(["/channels", "/overview?tab=talk", "/customers/c1"])).toEqual({ 字: "返回复盘", 去: "/overview?tab=talk" });
  expect(await 走(["/channels", "/dashboard", "/customers/c1"])).toEqual({ 字: "返回首页", 去: "/dashboard" });
  expect(await 走(["/channels", "/pool/approvals", "/customers/c1"])).toEqual({ 字: "返回放回审批", 去: "/pool/approvals" });
});

it("公海、渠道列表进来照旧（带页码）；客户之间按箭头换人，还是回原来那页", async () => {
  expect(await 走(["/invoicing", "/pool?page=3", "/customers/c1"])).toEqual({ 字: "返回公海（第 3 页）", 去: "/pool?page=3" });
  expect(await 走(["/channels", "/invoicing", "/customers/c1", "/customers/c2"])).toEqual({ 字: "返回开票", 去: "/invoicing" });
  // 回到开票再从渠道进同一位：按这一次的来处
  expect(await 走(["/invoicing", "/customers/c1", "/channels", "/customers/c1"])).toEqual({ 字: "返回渠道列表", 去: "/channels" });
});

it("复盘点去项目页：返回回到复盘（带原来的页签）", async () => {
  expect(await 走(["/overview?tab=talk", "/projects?ownerId=u1"])).toEqual({ 字: "返回复盘", 去: "/overview?tab=talk" });
});

it("项目和新线索不互指：线索页回项目，再回项目页还是回原来的复盘", async () => {
  expect(await 走(["/overview", "/projects", "/leads"])).toEqual({ 字: "返回项目列表", 去: "/projects" });
  expect(await 走(["/overview", "/projects", "/leads", "/projects"])).toEqual({ 字: "返回复盘", 去: "/overview" });
});

async function 字(记?: string) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  await page.route("http://back.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://back.test/projects/p1");
  if (记) await page.evaluate((h) => { (window as unknown as { __记: string }).__记 = h; }, 记);
  await page.addScriptTag({ content: bundle });
  await page.locator("#plain [data-testid=back-to-list]").waitFor();
  const 读 = (sel: string) => page.locator(`${sel} [data-testid=back-to-list]`).evaluate((a) => ({ 字: a.textContent?.trim(), 读屏: a.getAttribute("aria-label"), 去: a.getAttribute("href") }));
  const r = { 项目模式: await 读("#pm"), 不开: await 读("#plain"), errors };
  await page.close();
  return r;
}

it("没记过地址：项目模式写「返回新线索列表」、不开写「返回线索列表」，都回 /leads；读屏念的同一句", async () => {
  const r = await 字();
  expect(r.项目模式).toEqual({ 字: "返回新线索列表", 读屏: "返回新线索列表", 去: "/leads" });
  expect(r.不开).toEqual({ 字: "返回线索列表", 读屏: "返回线索列表", 去: "/leads" });
  expect(r.errors).toEqual([]);
});

it("记过线索第 2 页：项目模式写「返回新线索列表（第 2 页）」、回原地址", async () => {
  const r = await 字("/leads?page=2");
  expect(r.项目模式).toEqual({ 字: "返回新线索列表（第 2 页）", 读屏: "返回新线索列表（第 2 页）", 去: "/leads?page=2" });
  expect(r.不开.字).toBe("返回线索列表（第 2 页）");
  expect(r.errors).toEqual([]);
});

it("从「项目」视图点进项目详情：写返回项目列表，回的是带筛选和页码的视图", async () => {
  expect(await 走(["/customers?keyword=a", "/customers?view=projects&phase=x&page=2", "/projects/p1"])).toEqual({ 字: "返回项目列表（第 2 页）", 去: "/customers?view=projects&phase=x&page=2" });
});

it("项目视图 → 详情 → 浏览器后退：视图、筛选、滚动位置都在", async () => {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://back.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://back.test/customers?view=projects&f=due-soon");
  await page.addScriptTag({ content: 走包 });
  await page.locator("[data-row-key]").waitFor();
  await page.evaluate(() => { window.addEventListener("popstate", () => window.dispatchEvent(new Event("nav"))); window.scrollTo(0, 900); });
  await page.waitForFunction(() => sessionStorage.getItem("crm:list-return-y:v1")?.includes("900"));
  await page.evaluate(() => { (window as unknown as { __去: (h: string) => void }).__去("/projects/p1"); window.scrollTo(0, 0); });
  await page.locator("[data-testid=back-to-list]").waitFor();
  await page.goBack();
  await page.waitForFunction(() => location.search === "?view=projects&f=due-soon" && Math.abs(window.scrollY - 900) < 2);
  await page.close();
});
