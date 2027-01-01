/**
 * 首页「待办 N」抽屉和客户页背调卡的水合（T-1302）：服务端渲染一遍、浏览器里水合一遍，对不上就红。
 * 两处的抽屉 / 弹窗要预先备好（forceRender），但服务端画不出传送门，只能等水合完再挂。
 * 打包两份：一份在 node 里跑 renderToString（没有 window / document，和真服务端一样），一份在 Chromium 里 hydrateRoot。
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { createRequire } from "node:module";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

const plugin: Plugin = { name: "hydration", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/\.css$/, "");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/todo-actions$/, "export const 取首页待办=async()=>({项:[],总数:0,到期:{逾期:0,今天:0}});");
  stub(/customer-detail-actions$|customers\/\[id\]\/actions$|actions\/task-actions$/, "export const toggleTask=async()=>({ok:true}),completePlan=async()=>({ok:true});");
  stub(/project-followup-actions$|^\.\.\/actions$/, "export const patchCustomer=async()=>({ok:true});export const 项目沟通须知=async()=>({ok:false});");
  stub(/research-actions$/, `export const 企业客户背调=async()=>({上次:null,在跑:null,能发起:true});
    export const 背调价目=async()=>({可用:true,扣次:1,还剩:7,模拟:false,每日上限:10});
    export const 最近背调=async()=>null,认号码动作=async()=>null,存背调到客户=async()=>({ok:true}),认联系方式=async()=>({email:'',phone:''}),新建客户并存背调=async()=>({ok:true}),找同名客户=async()=>[];`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

const 树 = `
  import React from 'react'; import { App } from 'antd';
  import TodoChip from '@/app/(app)/dashboard/TodoChip';
  import EntResearchCard from '@/app/(app)/customers/[id]/EntResearchCard';
  const 树 = {
    todo: () => <App><TodoChip 待办数={2} 抽屉={{ 办: <p>提醒行</p>, 定数: 0, 办数: 1 }} /></App>,
    research: () => <App><EntResearchCard customerId="c1" customerName="Anna Beispiel" 档案={{ company: 'Lumora Trading GmbH' }} 能发起 /></App>,
  };`;

async function 打包(contents: string, platform: "node" | "browser") {
  const r = await build({
    stdin: { contents, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, platform, format: platform === "node" ? "cjs" : "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"development"' }, plugins: [plugin], logLevel: "silent",
  });
  return r.outputFiles[0].text;
}

let browser: Browser, bundle: string;
let 服务端: (k: string) => string;
beforeAll(async () => {
  const 端 = await 打包(`${树} import { renderToString } from 'react-dom/server'; module.exports = (k) => renderToString(React.createElement(树[k]));`, "node");
  const m = { exports: {} as unknown };
  new Function("require", "module", "exports", 端)(createRequire(path.resolve("package.json")), m, m.exports);
  服务端 = m.exports as typeof 服务端;
  bundle = await 打包(`${树} import { hydrateRoot } from 'react-dom/client';
    window.__水合 = (k) => { const C = 树[k]; hydrateRoot(document.getElementById('root'), <C />, { onRecoverableError: (e) => window.__错.push(String(e.message || e)) }); };`, "browser");
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 水合(k: "todo" | "research", 首屏: string): Promise<{ page: Page; 错: () => Promise<string[]> }> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  page.setDefaultTimeout(8000);
  const 控制台: string[] = [];
  page.on("pageerror", (e) => 控制台.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/^Warning: \[antd: \w+\] .*deprecated/.test(m.text())) 控制台.push(m.text()); });
  await page.route("http://hy.test/", (r) => r.fulfill({ contentType: "text/html", body: `<meta charset='utf-8'><link rel='icon' href='data:,'><div id='root'>${服务端(k)}</div>` }));
  await page.goto("http://hy.test/");
  // 记住服务端画出来的那个节点：整块重画的话它会被换掉（首屏闪一下）
  await page.evaluate((s) => { const w = window as unknown as { __原: Element | null; __错: string[] }; w.__原 = document.querySelector(s); w.__错 = []; }, 首屏);
  await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __水合: (k: string) => void }).__水合(x), k);
  return { page, 错: async () => [...控制台, ...(await page.evaluate(() => (window as unknown as { __错: string[] }).__错))] };
}
const 原节点还在 = (page: Page, s: string) => page.evaluate((x) => (window as unknown as { __原: Element | null }).__原 === document.querySelector(x), s);

it("待办抽屉：水合没有不一致、首屏节点不换；抽屉水合后就备好，提醒行照样数进 N", async () => {
  const { page, 错 } = await 水合("todo", ".cli-head-chip");
  try {
    await page.locator(".home-todo-drawer .cli-head-pop-l p").waitFor({ state: "attached" });
    await expect.poll(() => page.locator(".cli-head-chip b").textContent()).toBe("3");
    expect(await 错()).toEqual([]);
    expect(await 原节点还在(page, ".cli-head-chip")).toBe(true);
  } finally { await page.close(); }
}, 60_000);

it("背调卡：水合没有不一致、首屏节点不换；弹窗水合后就备好（没点开也有表单）", async () => {
  const { page, 错 } = await 水合("research", ".ent-rs-card");
  try {
    await page.locator(".ant-modal input").waitFor({ state: "attached" });
    expect(await page.locator(".ant-modal input").isVisible()).toBe(false);
    expect(await 错()).toEqual([]);
    expect(await 原节点还在(page, ".ent-rs-card")).toBe(true);
  } finally { await page.close(); }
}, 60_000);
