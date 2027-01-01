/**
 * 1213A-small4 审后修 5：客户表单点保存没过校验的「还差 N 项」小签（.cr-miss）和滚到第一处缺的格子，
 * 新建、编辑**都保留**（同一份表单、同一套行为，不加 editing 条件）——各一条用例钉住。
 * 不涉及日期，不依赖真实今天。
 */
import { 补全动作桩 } from "./helpers/action-stubs";
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "customer-form-miss", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 空跑 = "async()=>({ok:true})";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},replace(){},prefetch(){}});export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams();");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/project\/AttachEntry$/, "export default function A(){return null}");
  stub(/(^\.|\/customers)\/form-data-action$|line-lock-actions$/, 补全动作桩("src/app/(app)/customers/form-data-action.ts", "export const 取客户页表单料=async()=>({channels:[],建档:null});", "async()=>null"));
  stub(/^\.\.\/channels\/actions$/, `export const saveChannel=${空跑};`);
  stub(/customer-detail-actions$|customer-check-actions$|^(\.\/|\.\.\/)actions$/, `const f=${空跑};
    export const saveCustomer=async x=>{window.__存=x;return{ok:true,id:'new'}},checkDuplicate=async()=>null,推荐人候选=async()=>[],供应商候选=async()=>[];`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App,ConfigProvider} from 'antd';import zhCN from 'antd/locale/zh_CN';
    import {BusinessProvider} from '@/lib/business-client';import {DEFAULT_BUSINESS} from '@/lib/business-config';import {我Provider} from '@/lib/me-client';
    import CustomerForm from '@/app/(app)/customers/CustomerForm';
    const root=createRoot(document.getElementById('root'));
    const users=[{id:'me',name:'小王',email:'s1',role:'SALES',active:true},{id:'u2',name:'小张',email:'s2',role:'SALES',active:true}];
    window.__render=({编辑})=>{root.render(<ConfigProvider locale={zhCN}><App><BusinessProvider value={DEFAULT_BUSINESS}><我Provider value={{id:'me',name:'小王'}}>
      <CustomerForm open editing={编辑?{id:'c1',name:'老客户',phone:'13800000001',salesOwnerId:'u2',salesOwnerName:'小张',followStatus:'待跟进',decisionStatus:'了解中',updatedAt:'2000-01-01T00:00:00.000Z'}:null} users={users} channels={[]} onClose={()=>{}}/>
    </我Provider></BusinessProvider></App></ConfigProvider>);};
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 打开(编辑: boolean) {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  await page.route("http://src.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://src.test/"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
  await page.evaluate((x) => (window as unknown as { __render: (x: { 编辑: boolean }) => void }).__render(x), { 编辑 });
  await page.getByRole("button", { name: /保\s*存/ }).first().waitFor();
  return { page, errors };
}
const 轮询 = <T,>(fn: () => T | Promise<T>) => expect.poll(fn, { timeout: 5000 });

describe("客户表单点保存没过：「还差 N 项」小签，新建、编辑都在", () => {
  it("新建：什么都没填点保存 → 底栏出「还差 N 项」小签（N ≥ 1）", async () => {
    const { page, errors } = await 打开(false);
    try {
      expect(await page.locator(".cr-miss").count()).toBe(0);
      await page.getByRole("button", { name: /保\s*存/ }).first().click();
      await 轮询(() => page.locator(".cr-miss").first().innerText()).toMatch(/^还差 [1-9]\d* 项$/);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });

  it("编辑：把名称清空再点保存 → 同样出「还差 1 项」小签；重新填上，小签数跟着收掉", async () => {
    const { page, errors } = await 打开(true);
    try {
      expect(await page.locator(".cr-miss").count()).toBe(0);
      await page.locator("input#name").fill("");
      await page.getByRole("button", { name: /保\s*存/ }).first().click();
      await 轮询(() => page.locator(".cr-miss").first().innerText()).toBe("还差 1 项");
      await page.locator("input#name").fill("老客户改名");
      await 轮询(() => page.locator(".cr-miss").count()).toBe(0);
      expect(errors).toEqual([]);
    } finally { await page.close(); }
  });
});
