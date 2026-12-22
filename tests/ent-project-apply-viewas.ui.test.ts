/**
 * 切换视图（只读）时，项目页顶上「待我批的入组申请」：服务端回拒写，
 * 「拒绝」和「同意」一样——不弹成功提示、不收起这一行、不做乐观更新，行下显示同一句红字
 */
import { afterAll, beforeAll, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { 读全局样式 } from "./css-read";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const 拒写话 = "正在切换视图（只读）：不能改任何数据。要改请先点顶上的「退出」回到自己的身份";
const plugin: Plugin = { name: "apply-viewas", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, a => ({ path: a.path, namespace: "fixture", pluginData: code }));
  const 记 = "(n)=>async(...a)=>{(window.__calls||(window.__calls=[])).push([n,...a]);return window.__reply?window.__reply(n,...a):{ok:true}}";
  stub(/^next\/navigation$/, "export const useRouter=()=>({refresh(){},push(){},prefetch(){}});");
  stub(/^next\/link$/, "export default function L({prefetch,...p}){return <a {...p}/>}");
  stub(/^\.\/actions$/, `const r=${记};export const 回项目邀请=r('回邀请'),批项目入组申请=r('批入组申请');export const 补填项目底价=async()=>({ok:true});`);
  b.onLoad({ filter: /.*/, namespace: "fixture" }, a => ({ contents: a.pluginData, loader: "jsx", resolveDir: process.cwd() }));
} };
beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import {切换视图Provider as VP} from '@/components/ViewAsContext';import InviteInbox from '@/app/(app)/projects/InviteInbox';
    createRoot(document.getElementById('root')).render(<App><VP value={true}>
      <InviteInbox 邀请们={[]} 申请们={[{id:'a1',projectId:'p1',项目:'甲项目',申请人:'教练乙',createdAt:'2000-01-01T01:00:00.000Z'}]}/>
    </VP></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"' }, plugins: [plugin], logLevel: "silent" })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

const 调用 = (page: Page) => page.evaluate(() => (window as unknown as { __calls?: unknown[][] }).__calls ?? []);

it("切换视图（只读）中批入组申请：拒绝和同意一样，服务端拒写时没有成功提示、行不收起、红字同一句", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } }); page.setDefaultTimeout(5000);
  const errors: string[] = []; page.on("pageerror", e => errors.push(e.message));
  try {
    await page.clock.install();
    await page.addInitScript((话) => { (window as unknown as Record<string, unknown>).__reply = () => ({ ok: false, error: 话 }); }, 拒写话);
    await page.route("http://apply.test/**", r => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
    await page.goto("http://apply.test"); await page.addStyleTag({ content: 读全局样式() }); await page.addScriptTag({ content: bundle });
    await page.getByText("待我批的入组申请（1）").waitFor();
    await page.getByRole("button", { name: /^拒\s*绝$/ }).click();
    await page.getByRole("alert").filter({ hasText: "正在切换视图（只读）：不能改任何数据" }).waitFor();
    expect(await 调用(page)).toEqual([["批入组申请", "a1", false]]);
    expect(await page.locator(".undo-bar").count()).toBe(0);
    expect(await page.getByText("已拒绝", { exact: false }).count()).toBe(0);
    await page.clock.runFor(12000);
    await page.getByText("待我批的入组申请（1）").waitFor();
    // 同意被拒：同一句红字
    await page.getByRole("button", { name: /^同\s*意$/ }).click();
    await page.waitForFunction(() => ((window as unknown as { __calls?: unknown[] }).__calls ?? []).length > 1);
    expect(await page.getByRole("alert").filter({ hasText: 拒写话 }).count()).toBe(1);
    expect(errors).toEqual([]);
  } finally { await page.close(); }
});
