/** T-1563 离职交接「平均移交」名单：关了接收的人灰着写原因、不参与分配；全关了按钮点不了并说为什么 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, 有候选: string, 无候选: string, 有冷却: string, 有单条: string, 有项目: string, 有别线: string;
const 一个项目 = "[{id:'p1',name:'虚构项目',客户:'同事的客户'}]";
const plugin: Plugin = { name: "t1563", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/settings\/actions$/, "export const deactivateUser=async()=>({ok:true});");
  const 记 = `const 记=(名)=>async(...x)=>{(window.__调=window.__调||[]).push([名,...x]);return{ok:true,message:'好了'}};`;
  stub(/^\.\/actions$/, `${记}export const 交接客户=记('交接客户'),交接项目=记('交接项目'),交接全部=记('交接全部'),交接平均=记('交接平均'),交接人工指定=记('交接人工指定'),交接分线=记('交接分线'),交接前留别线=async(...x)=>{(window.__问=window.__问||[]).push(x);return window.__留??null};`);
  stub(/handover-actions$/, `${记}export const 确认交接=记('确认交接'),撤回交接=记('撤回交接'),拒收交接=记('拒收交接'),改接手人=记('改接手人');`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, (a) => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
let 包: string;
beforeAll(async () => {
  包 = (await build({
    stdin: { loader: "tsx", resolveDir: process.cwd(), contents: `
      import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';
      import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';
      import HandoverView from '@/app/(app)/projects/handover/HandoverView';
      const 候选=window.__料;
      const 人们=[{id:'a',name:'离职甲',上级:'上级',交接中:false,单条等确认:0,客户:[{id:'c1',name:'虚构公司一',项目数:0},{id:'c2',name:'虚构公司二',项目数:0}],项目:[],其余:{线索:0,渠道:0,主渠道:0,待办:0}}];
      window.__go=()=>createRoot(document.getElementById('root')).render(<ConfigProvider><App><BusinessProvider value={DEFAULT_BUSINESS}>
        <HandoverView 人们={人们} 候选={候选} 平均候选={{a:候选}} 项目模式 系统管理员 下属={[]}/></BusinessProvider></App></ConfigProvider>);
    ` }, bundle: true, write: false, format: "iife", jsx: "automatic",
    alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent",
  })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(候选: object[]): Promise<Page> {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } }); page.setDefaultTimeout(5000);
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test"); await page.addStyleTag({ content: 读全局样式() });
  await page.addScriptTag({ content: `window.__料=${JSON.stringify(候选)};${包}` });
  await page.evaluate(() => (window as unknown as Record<string, () => void>).__go());
  return page;
}
const 关了 = "「接收新线索」关着";

it("平均移交名单：关了接收的灰着写原因、勾不上，真发起不带他", async () => {
  const page = await 开([{ id: "x", name: "接手甲" }, { id: "y", name: "接手乙", 暂停话: 关了 }, { id: "z", name: "接手丙" }]);
  try {
    await page.getByRole("button", { name: "平均移交" }).click();
    const 行 = page.locator(".ls-ho-avg-pop .ls-ho-avg-row", { hasText: "接手乙" });
    await 行.waitFor();
    expect(await 行.innerText()).toContain(关了);
    expect(await 行.locator("input").isDisabled()).toBe(true);
    expect(await 行.locator("input").isChecked()).toBe(false);
    await page.locator(".ls-ho-avg-pop .ant-modal-footer .ant-btn-primary").click();
    await page.waitForFunction(() => (window as unknown as { __调?: unknown[] }).__调?.length);
    const 调 = await page.evaluate(() => (window as unknown as { __调: unknown[][] }).__调);
    expect(调[0][0]).toBe("交接平均");
    expect(调[0][2]).toEqual(["x", "z"]);
  } finally { await page.close(); }
}, 30_000);

it("能分的人全关了接收：按钮点不了", async () => {
  const page = await 开([{ id: "x", name: "接手甲", 暂停话: 关了 }]);
  try {
    const 钮 = page.getByRole("button", { name: "平均移交" });
    await 钮.waitFor();
    expect(await 钮.isDisabled()).toBe(true);
  } finally { await page.close(); }
}, 30_000);
