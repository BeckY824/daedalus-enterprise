/** 在记录页里处理完看不到这条了（T-1757）：回来处那张列表的原地址和滚动处，不回客户总列表。真浏览器挂真的 ListMemory，页面是假的 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser; let bundle: string;
const 路由桩 = `import {useSyncExternalStore} from 'react';
  const 听=new Set();const 订=(f)=>{听.add(f);return()=>听.delete(f)};
  window.__go=(u)=>{history.pushState(null,'',u);scrollTo(0,0);听.forEach(f=>f())};
  export const useRouter=()=>({push:window.__go,replace(){},refresh(){},prefetch(){},back(){}});
  export const usePathname=()=>useSyncExternalStore(订,()=>location.pathname);
  export const useSearchParams=()=>new URLSearchParams(useSyncExternalStore(订,()=>location.search));`;
beforeAll(async () => {
  const r = await build({ stdin: { contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client'; import {usePathname} from 'next/navigation';
    import {ListMemory} from '@/components/ListReturn'; import {读来处,离开记录去哪} from '@/lib/record-from';
    const 去=(u)=>(e)=>{e.preventDefault();window.__go(u)};
    const 高={height:60};
    const 页=()=>{const p=usePathname();
      window.__离开=()=>window.__go(离开记录去哪(location.pathname,'/customers'));
      const 行=(p)=><ul>{Array.from({length:window.__行数},(_,i)=><li key={i} style={高}><a id={'p'+i} href={'/customers/c'+i} onClick={去('/customers/c'+i)}>客户{i}</a></li>)}</ul>;
      return <><ListMemory/>{p==='/customers'||p==='/pool' ? 行(p)
        : p==='/messages' ? <a id="msg" href="/customers/c9" onClick={去('/customers/c9')}>消息</a>
        : <span>详情</span>}</>};
    window.__行数=60; createRoot(document.getElementById('root')).render(<页/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, logLevel: "silent",
  plugins: [{ name: "leave-record", setup(b) {
    b.onResolve({ filter: /^next\/(link|navigation)$/ }, (a) => ({ path: a.path, namespace: "stub" }));
    b.onLoad({ filter: /.*/, namespace: "stub" }, (a) => ({ contents: a.path === "next/link" ? "export default function L({prefetch,...p}){return <a {...p}/>}" : 路由桩, loader: "jsx", resolveDir: process.cwd() }));
  } }] });
  bundle = r.outputFiles[0].text; browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(址: string) {
  const context = await browser.newContext({ viewport: { width: 1366, height: 700 } });
  const page = await context.newPage(); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://list.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><style>body{margin:0}ul{margin:0;padding:0}</style><div id='root'></div>" }));
  await page.goto(`http://list.test${址}`);
  await page.addScriptTag({ content: bundle });
  return { page, errors, 关: () => context.close(), y: () => page.evaluate(() => Math.round(scrollY)) };
}

const 走 = (page: Awaited<ReturnType<typeof 开>>["page"], u?: string) =>
  page.evaluate((u) => { const w = window as unknown as { __go: (u: string) => void; __离开: () => void }; if (u) w.__go(u); else w.__离开(); }, u);
const 址 = (page: Awaited<ReturnType<typeof 开>>["page"]) => page.evaluate(() => location.pathname + location.search);
const 列表 = "/customers?view=projects&pc=14&page=2";

it("从列表第 2 页中间进客户，处理完回同一地址、原滚动处", async () => {
  const { page, errors, 关, y } = await 开(列表);
  await page.evaluate(() => scrollTo(0, 1500));
  await page.locator("#p30").click();
  await page.evaluate(() => { (window as unknown as { __行数: number }).__行数 = 59; });
  await 走(page);
  expect(await 址(page)).toBe(列表);
  await expect.poll(y).toBe(1500);
  expect(errors).toEqual([]);
  await 关();
});
it("从消息直接点进客户：回消息", async () => {
  const { page, 关 } = await 开("/messages");
  await page.locator("#msg").click();
  await 走(page);
  expect(await 址(page)).toBe("/messages");
  await 关();
});
it("新标签页直接开链接：没有最近列表回 /customers", async () => {
  const { page, 关 } = await 开("/customers/c1");
  await 走(page);
  expect(await 址(page)).toBe("/customers");
  await 关();
});
it("没有来处但看过列表：回最近那张", async () => {
  const { page, 关 } = await 开("/pool?page=3");
  await 走(page, "/customers/c1");
  await page.evaluate(() => sessionStorage.removeItem("crm:list-return-from:v1"));
  await 走(page);
  expect(await 址(page)).toBe("/pool?page=3");
  await 关();
});
it("来处是这位客户自己或别的记录页：不来回跳，回最近那张", async () => {
  const { page, 关 } = await 开("/pool");
  for (const 坏 of ["/customers/c1?x=1", "/projects/gone"]) {
    await 走(page, "/customers/c1");
    await page.evaluate((v) => sessionStorage.setItem("crm:list-return-from:v1", JSON.stringify({ "/customers/c1": v })), 坏);
    await 走(page);
    expect(await 址(page)).toBe("/pool");
  }
  await 关();
});
