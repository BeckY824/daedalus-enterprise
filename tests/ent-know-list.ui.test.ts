/** 抽屉「知晓」组（T-1690 四）：打开才取、关上只标画出来的、取数出错不标、看别人不取、不进待办数 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import { 补全动作桩 } from "./helpers/action-stubs";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "know", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/\.css$/, "");
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "/* 和真的 Link 一样不整页跳走：整页跳了页面上记的「标了哪些」就没了 */export default function L({prefetch,onClick,...p}){return <a {...p} onClick={e=>{e.preventDefault();onClick?.(e)}}/>}");
  stub(/^\.\/todo-actions$/, "export const 取首页待办=async()=>({项:[],总数:1,到期:{逾期:0,今天:0},项目:0});");
  stub(/customer-detail-actions$|customers\/\[id\]\/actions$|actions\/task-actions$/, "export const toggleTask=async()=>({ok:true}),completePlan=async()=>({ok:true});");
  stub(/notice-actions$/, 补全动作桩("src/actions/notice-actions.ts", `export const 读知晓=async()=>{window.__取=(window.__取||0)+1;if(window.__错)throw new Error('x');
    const 项=window.__库.filter(x=>!window.__读.includes(x.id)).map(x=>({...x,版:'版'+x.id}));return {项:项.slice(0,20),还有:Math.max(0,项.length-20)};};
    export const 标已读=async(看过)=>{window.__交=看过;window.__读.push(...看过.map(x=>x.id));return window.__库.length-window.__读.length;};`));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {切换视图Provider} from '@/components/ViewAsContext';
    import TodoChip from '@/app/(app)/dashboard/TodoChip';
    window.__画=(视图中)=>createRoot(document.getElementById('root')).render(<App><切换视图Provider value={视图中}><TodoChip 待办数={1}/></切换视图Provider></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

type W = { __库: unknown[]; __读: string[]; __取?: number; __错?: boolean; __画: (v: boolean) => void };
const 条 = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `n${i}`, 标题: `消息 ${i}`, 时: new Date(1_700_020_000_000 - i * 1000).toISOString(), 链接: i ? null : "/messages" }));
async function 开页(n: number, 选: { 错?: boolean; 视图?: boolean } = {}): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://know.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://know.test/x");
  await page.addScriptTag({ content: bundle });
  await page.evaluate(({ 库, 错, 视图 }) => { const w = window as unknown as W; w.__库 = 库; w.__读 = []; w.__错 = 错; w.__画(!!视图); }, { 库: 条(n), ...选 });
  return page;
}
const 读了 = (p: Page) => p.evaluate(() => (window as unknown as W).__读);
const 开 = (p: Page) => p.locator(".cli-head-chip").click();
const 关 = async (p: Page) => { await p.keyboard.press("Escape"); await expect.poll(() => p.locator(".home-todo-drawer.ant-drawer-open").count()).toBe(0); };
const 行 = (p: Page) => p.locator("[data-testid=home-know-item]");

it("打开才取；关上按编号标画出来的，新来没画的仍未读；再打开没了；待办数不变", async () => {
  const p = await 开页(2);
  try {
    expect(await p.evaluate(() => (window as unknown as W).__取)).toBeUndefined();
    await 开(p);
    await expect.poll(() => 行(p).count()).toBe(2);
    expect(await p.locator(".cli-head-chip").textContent()).toBe("待办 1");
    await p.evaluate(() => (window as unknown as W).__库.push({ id: "新", 标题: "后来的", 时: new Date(1_700_020_000_000).toISOString(), 链接: null }));
    await 关(p);
    await expect.poll(() => 读了(p)).toEqual(["n0", "n1"]);
    expect(await p.evaluate(() => (window as unknown as { __交: unknown }).__交)).toEqual([{ id: "n0", 版: "版n0" }, { id: "n1", 版: "版n1" }]);
    await 开(p);
    await expect.poll(() => 行(p).allTextContents()).toEqual([expect.stringContaining("后来的")]);
  } finally { await p.close(); }
}, 60_000);

it("超过 20 条：画 20 条、写还有几条、链到消息页；点链接那条关抽屉、只标画出来的", async () => {
  const p = await 开页(23);
  try {
    await 开(p);
    await expect.poll(() => 行(p).count()).toBe(20);
    expect(await p.locator("[data-testid=home-know-more]").textContent()).toContain("还有 3 条，去消息看");
    expect(await p.locator("[data-testid=home-know-more]").getAttribute("href")).toBe("/messages");
    await p.getByRole("link", { name: "消息 0" }).click();
    await expect.poll(() => 读了(p)).toEqual(Array.from({ length: 20 }, (_, i) => `n${i}`));
    await expect.poll(() => p.locator(".home-todo-drawer.ant-drawer-open").count()).toBe(0);
  } finally { await p.close(); }
}, 60_000);

it("取数出错写没读出来、不标；一条没有整组不画；看别人不取不标", async () => {
  const 错页 = await 开页(2, { 错: true }), 空页 = await 开页(0), 别人 = await 开页(2, { 视图: true });
  try {
    await 开(错页);
    await 错页.getByText("知晓没读出来").waitFor();
    await 关(错页);
    expect(await 读了(错页)).toEqual([]);
    await 开(空页);
    await expect.poll(() => 空页.evaluate(() => (window as unknown as W).__取)).toBe(1);
    expect(await 空页.getByText("知晓").count()).toBe(0);
    await 开(别人);
    await 别人.locator("[data-testid=today-do]").waitFor();
    await 关(别人);
    expect([await 别人.evaluate(() => (window as unknown as W).__取), await 读了(别人)]).toEqual([undefined, []]);
  } finally { await Promise.all([错页.close(), 空页.close(), 别人.close()]); }
}, 60_000);
