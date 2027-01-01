/** 财务放行框（T-1056）：「不同意的原因」只跟着「不同意」发出去 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { build, type Plugin } from "esbuild";
import path from "node:path";
import { chromium, type Browser, type Page } from "playwright";

let browser: Browser, bundle: string;
const plugin: Plugin = { name: "stub", setup(b) {
  const stub = (filter: RegExp, code: string) => b.onResolve({ filter }, (a) => ({ path: a.path, namespace: "fx", pluginData: code }));
  stub(/^next\/navigation$/, "const r={refresh(){return window.__刷?.()},push(){},prefetch(){}};export const useRouter=()=>r;export const usePathname=()=>'/';export const useSearchParams=()=>new URLSearchParams();");
  stub(/\.css$/, "");
  stub(/shipment-actions$/, "const f=async()=>({ok:true});export const 改备货状态动作=f,撤销备好动作=f,撤销已发货动作=f,撤销已签收动作=f,改完再提动作=f,财务撤回放行动作=f,客户退回动作=f;export const 放行摆数动作=async()=>null;export const 放行发货动作=async(...a)=>{(window.__调||=[]).push(a[2]);return {ok:true}};");
  b.onLoad({ filter: /.*/, namespace: "fx" }, (a) => ({ contents: a.pluginData as string, loader: "jsx", resolveDir: process.cwd() }));
} };

beforeAll(async () => {
  bundle = (await build({ stdin: { contents: `
    import React from 'react';import {createRoot} from 'react-dom/client';import {App} from 'antd';
    import R from '@/packs/finance/ui/projects/id/finance/ShipRelease';
    createRoot(document.getElementById('root')).render(<App><R projectId='p' 单={{id:'s',版本:'v'}} 数={{平台单:false,款齐:window.__款齐,不自动判:null,提示:null,按币:[]}} 追款人们={[{id:'u',name:'甲'}]} 默认追款人='u' 默认币='CNY'/></App>);
  `, loader: "tsx", resolveDir: process.cwd() }, bundle: true, write: false, format: "iife", jsx: "automatic", alias: { "@": path.resolve("src") }, define: { "process.env.NODE_ENV": '"production"', "process.env": "{}" }, plugins: [plugin] })).outputFiles[0].text;
  browser = await chromium.launch();
}, 120_000);
afterAll(async () => { await browser?.close(); });

/** 先选「不同意」写上原因，页面停在这里 */
async function 写了原因(款齐: boolean | null = true) {
  const page = await browser.newPage(); page.setDefaultTimeout(5000);
  await page.route("http://proj.test/**", (r) => r.fulfill({ contentType: "text/html", body: "<meta charset='utf-8'><div id='root'></div>" }));
  await page.goto("http://proj.test/");
  await page.evaluate((v) => { (window as unknown as { __款齐: boolean | null }).__款齐 = v; }, 款齐);
  await page.addScriptTag({ content: bundle });
  await 选(page, "不同意");
  await page.getByLabel("不同意的原因").fill("缓一缓");
  return page;
}
const 选 = (page: Page, 项: string) => page.locator(".ant-segmented-item-label", { hasText: new RegExp(`^${项}$`) }).click();
async function 发出的(page: Page, 按钮: string) {
  await page.getByRole("button", { name: 按钮, exact: true }).click();
  await page.waitForFunction(() => !!(window as unknown as { __调?: unknown[] }).__调);
  const x = await page.evaluate(() => (window as unknown as { __调: Record<string, unknown>[] }).__调[0]);
  await page.close();
  return x;
}

describe("放行框带不带原因", () => {
  it("改选同意：不带", async () => {
    const page = await 写了原因();
    await 选(page, "同意");
    expect(await 发出的(page, "同意发货")).toMatchObject({ verdict: "同意", reason: "" });
  });
  it("先发三格带字样，填上后还在", async () => {
    const page = await 写了原因();
    await 选(page, "款没到同意先发");
    const 字样 = () => page.locator(".ship-release label.fin-date").allInnerTexts();
    expect((await 字样()).map((x) => x.split("\n")[0].trim())).toEqual(["欠多少", "哪天付", "谁追"]);
    await page.getByLabel("欠多少").fill("12");
    expect((await 字样()).map((x) => x.split("\n")[0].trim())).toEqual(["欠多少", "哪天付", "谁追"]);
    await page.close();
  });
  it("改选先发：不带", async () => {
    const page = await 写了原因();
    await 选(page, "款没到同意先发");
    expect(await 发出的(page, "同意发货")).toMatchObject({ verdict: "先发", reason: "" });
  });
  it("判不了款齐、确认后同意：不带", async () => {
    const page = await 写了原因(null);
    await 选(page, "同意");
    await page.getByRole("button", { name: "同意发货", exact: true }).click();
    expect(await 发出的(page, "确认同意")).toMatchObject({ verdict: "同意", reason: "", confirmUnjudged: true });
  });
  it("不同意：照带", async () => {
    expect(await 发出的(await 写了原因(), "提交不同意")).toMatchObject({ verdict: "不同意", reason: "缓一缓" });
  });
});

describe("点完等新样子", () => {
  it("放行成了、新样子还没回来：钮一直转、再点不发第二次；回来才停", async () => {
    const p = await 写了原因();
    await 选(p, "同意");
    await p.evaluate(() => { const w = window as unknown as { __刷: () => Promise<void>; __放: () => void }; w.__刷 = () => new Promise((r) => { w.__放 = r; }); });
    await p.getByRole("button", { name: /同意发货/ }).click();
    await p.waitForFunction(() => !!(window as unknown as { __放?: unknown }).__放);
    const 转着 = () => p.getByRole("button", { name: /同意发货/ }).evaluate((el) => el.classList.contains("ant-btn-loading"));
    expect(await 转着()).toBe(true);
    await p.getByRole("button", { name: /同意发货/ }).click({ force: true });
    expect(await p.evaluate(() => (window as unknown as { __调?: unknown[] }).__调?.length ?? 0)).toBe(1);
    await p.evaluate(() => (window as unknown as { __放: () => void }).__放());
    await expect.poll(() => p.getByRole("button", { name: /同意发货/ }).evaluate((el) => el.classList.contains("ant-btn-loading"))).toBe(false);
    await p.close();
  });
});
