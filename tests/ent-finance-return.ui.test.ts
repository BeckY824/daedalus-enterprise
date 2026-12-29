/** 财务页点进项目，再点页内「返回」（T-1560）：回到点进去时的那一处；列表变短停在最底下；从别处进的项目不受影响。真浏览器挂真的 ListMemory，页面是假的 */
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
    import {ListMemory} from '@/components/ListReturn'; import {读来处} from '@/lib/record-from';
    const 去=(u)=>(e)=>{e.preventDefault();window.__go(u)};
    const 高={height:60};
    const 页=()=>{const p=usePathname();
      return <><ListMemory/>{p==='/invoicing'
        ? <ul>{Array.from({length:window.__行数},(_,i)=><li key={i} style={高}><a id={'p'+i} href={'/projects/p'+i} onClick={去('/projects/p'+i)}>项目{i}</a></li>)}</ul>
        : p==='/messages' ? <a id="msg" href="/projects/p9" onClick={去('/projects/p9')}>消息</a>
        : <><a id="back" href="#" onClick={(e)=>去(读来处(location.pathname))(e)}>返回</a><a id="fin" href="/invoicing" onClick={去('/invoicing?tab=待办')}>财务</a></>}</>};
    window.__行数=60; createRoot(document.getElementById('root')).render(<页/>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, logLevel: "silent",
  plugins: [{ name: "finance-return", setup(b) {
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

it("点进项目再点「返回」：停在原来那一处", async () => {
  const { page, errors, 关, y } = await 开("/invoicing?tab=待办");
  await page.evaluate(() => scrollTo(0, 1500));
  await page.locator("#p30").click();
  await page.locator("#back").click();
  await expect.poll(y).toBe(1500);
  expect(errors).toEqual([]);
  await 关();
});
it("回来时列表变短了：停在最底下，不报错", async () => {
  const { page, errors, 关, y } = await 开("/invoicing?tab=待办");
  await page.evaluate(() => scrollTo(0, 2400));
  await page.locator("#p45").click();
  await page.evaluate(() => { (window as unknown as { __行数: number }).__行数 = 30; });
  await page.locator("#back").click();
  await expect.poll(y, { timeout: 9000 }).toBe(30 * 60 - 700);
  expect(errors).toEqual([]);
  await 关();
});
it("从消息进的项目：返回回消息；从那里另点去财务页，从顶上看起", async () => {
  const { page, 关, y } = await 开("/invoicing?tab=待办");
  await page.evaluate(() => scrollTo(0, 1500));
  await page.waitForTimeout(250);
  await page.evaluate(() => (window as unknown as { __go: (u: string) => void }).__go("/messages"));
  await page.locator("#msg").click();
  await page.locator("#back").click();
  await page.locator("#msg").click();
  await page.locator("#fin").click();
  await page.locator("#p0").waitFor();
  await page.waitForTimeout(400);
  expect(await y()).toBe(0);
  await 关();
}, 20_000);
