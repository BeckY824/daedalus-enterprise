/**
 * T-1740 页面那半：备注就地改撞了以后，带回草稿、存的途中、按钮存、清空这几处都不盖别人、不丢字。
 * 真组件、假服务端（比对规矩和 remark-seen 一样）
 */
import { 读全局样式 } from "./css-read";
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type BrowserContextOptions, type Page } from "playwright";
import { 补全动作桩 } from "./helpers/action-stubs";

let browser: Browser, 包: string;
const 桩: Plugin = { name: "remark-seen", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){window.__刷新页?.()},push(){},replace(){}});export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/useTransferConfirm$/, "export const useTransferConfirm=()=>({先问转走的项目:async()=>true});");
  stub(/customer-check-actions$|customer-actions$|^\.\.\/actions$/, 补全动作桩("src/actions/customer-actions.ts", "export const patchCustomer=(id,f,v,ok,seen)=>window.__patch(v,seen);"));
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  包 = (await build({ stdin: { contents: `
    import React,{useState} from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import InlineField from '@/app/(app)/customers/[id]/InlineField';
    window.__库='原来的';window.__慢=false;
    window.__patch=async(v,seen)=>{
      if(window.__慢) await new Promise((ok)=>{window.__放=ok});
      const t=(x)=>(x??'').trim();
      if(t(window.__库)!==t(seen)&&t(window.__库)!==t(v)) return {ok:false,error:'这段刚被 测试乙 改过，先看看新的再存',现:window.__库};
      window.__库=v;window.__刷新页();return {ok:true,值:v};
    };
    function 页(){const [v,s]=useState(window.__库);window.__刷新页=()=>s(window.__库);
      return <div><InlineField customerId="c1" field="remark" label="备注" kind="textarea" value={v}/><button id="away">别处</button></div>;}
    const root=createRoot(document.getElementById('root'));let n=0;
    window.__挂=()=>root.render(<App><页 key={++n}/></App>);window.__挂();
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [桩] })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

async function 开(f: (p: Page) => Promise<void>, opt: BrowserContextOptions = {}) {
  const ctx = await browser.newContext(opt); const p = await ctx.newPage(); p.setDefaultTimeout(5000);
  const errors: string[] = []; p.on("pageerror", e => errors.push(e.message));
  await p.route("http://remark.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  try {
    await p.goto("http://remark.test"); await p.evaluate("window.process={env:{}}"); await p.addStyleTag({ content: 读全局样式() }); await p.addScriptTag({ content: 包 });
    await f(p);
    expect(errors).toEqual([]);
  } finally { await ctx.close(); }
}
const 点开 = (p: Page) => p.getByRole("button", { name: "编辑备注" }).click();
const 框 = (p: Page) => p.locator("textarea:not([aria-hidden])");
const 库 = (p: Page) => p.evaluate("window.__库");
const 歇 = (p: Page) => p.waitForTimeout(200);
const 提示 = (p: Page) => p.getByRole("alert").filter({ hasText: "改过" });
async function 撞一次(p: Page) {
  await 点开(p); await 框(p).fill("甲写的");
  await p.evaluate("window.__库='乙写的'");
  await p.click("#away");
  await 提示(p).waitFor();
}

it("撞了、离开再回来、点开、点别处：库里仍是别人的，提示还在", () => 开(async (p) => {
  await 撞一次(p);
  await p.evaluate("window.__挂()");
  await 点开(p);
  await expect.poll(() => 框(p).inputValue()).toBe("甲写的");
  await p.click("#away"); await 歇(p);
  expect(await 库(p)).toBe("乙写的");
  expect(await 提示(p).innerText()).toContain("乙写的");
}));

it("存的途中框只读、显示正在存，打不进去，字不丢", () => 开(async (p) => {
  await p.evaluate("window.__慢=true");
  await 点开(p); await 框(p).fill("第一句");
  await 框(p).press("Control+Enter");
  await p.getByText("正在存").waitFor();
  await 框(p).pressSequentially("第二句");
  expect(await 框(p).inputValue()).toBe("第一句");
  await p.evaluate("window.__放()"); await 歇(p);
  expect(await 库(p)).toBe("第一句");
}));

it("手机上撞了不改字：点「照我的存」能存上", () => 开(async (p) => {
  await 撞一次(p);
  await 框(p).tap();
  await p.getByRole("button", { name: "照我的存" }).tap();
  await expect.poll(() => 库(p)).toBe("甲写的");
  await expect.poll(() => 框(p).count()).toBe(0);
}, { viewport: { width: 390, height: 800 }, hasTouch: true, isMobile: true }));

it("Windows 上提示里的键位和框下那行一致", () => 开(async (p) => {
  await p.evaluate("Object.defineProperty(navigator,'platform',{get:()=>'Win32'})");
  await p.evaluate("window.__挂()");
  await 撞一次(p);
  expect(await 提示(p).innerText()).toContain("Ctrl+↵");
  expect(await 提示(p).innerText()).not.toContain("⌘");
}));

it("带回旧草稿后点清空，照新内容再改：照常存上，不报刚被改过", () => 开(async (p) => {
  await 点开(p); await 框(p).fill("草稿"); await 歇(p);
  await p.evaluate("window.__库='乙写的';window.__挂()");
  await 点开(p);
  await p.getByRole("button", { name: "清空" }).click();
  await expect.poll(() => 框(p).inputValue()).toBe("乙写的");
  await 框(p).fill("乙写的，再加一句"); await p.click("#away"); await 歇(p);
  expect(await 提示(p).count()).toBe(0);
  expect(await 库(p)).toBe("乙写的，再加一句");
}));

it("没人改过：连着改两次照常存", () => 开(async (p) => {
  for (const s of ["一改", "二改"]) {
    await 点开(p); await 框(p).fill(s); await p.click("#away");
    await expect.poll(() => 库(p)).toBe(s);
    await expect.poll(() => 框(p).count()).toBe(0);
  }
}));
